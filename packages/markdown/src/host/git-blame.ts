import type { Writable } from "node:stream";
import type { Cancellation } from "../shared/rpc/lifecycle";
import { spawn, type SpawnOptionsWithoutStdio } from "node:child_process";
import { open, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { MAX_DIFF_CHARS } from "../shared/diff";
import { parseBlamePorcelain } from "../shared/git-blame";
import type { GitBlameLineResult, GitBlameSnapshot } from "../shared/git-blame";

/** Soft cap so a pathological commit message cannot inflate the panel bind. */
const MAX_BODY_CHARS = 8_000;
const MAX_CACHED_BODIES = 128;

/** The host runner owns stdin, timeout and bounded output; plugins never spawn. */
export type GitBlameRunner = (options: {
  args: readonly string[];
  cwd: string;
  stdin?: string;
  token?: Cancellation | undefined;
  timeoutMs: number;
  maxBuffer?: number;
}) => Promise<{ stdout: string; stderr: string }>;

export interface SpawnGitOptions {
  /** The `git` to run; by default the one on the PATH. */
  readonly program?: string;
  /** Added to the process's own environment for every `git` it runs. */
  readonly env?: Readonly<Record<string, string>>;
}

export function createSpawnBlameRunner(
  launch: typeof spawn = spawn,
  { program = "git", env }: SpawnGitOptions = {},
): GitBlameRunner {
  return ({ args, cwd, stdin, token, timeoutMs, maxBuffer = 2_000_000 }) =>
    new Promise((resolve, reject) => {
      if (token?.cancelled) {
        return reject(new Error("Blame cancelled"));
      }
      const child = launch(program, [...args], spawnOptions(cwd, env));
      let stdout = "";
      let stderr = "";
      let bytes = 0;
      let settled = false;
      const finish = (error?: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        void unsubscribe?.();
        if (error) {
          child.kill("SIGKILL");
          reject(error);
        } else {
          resolve({ stdout, stderr });
        }
      };
      const timer = setTimeout(
        () => finish(new Error(`git timed out after ${timeoutMs}ms`)),
        timeoutMs,
      );
      const unsubscribe = token?.onCancel(() =>
        finish(new Error("Blame cancelled")),
      );
      const collect = (chunk: string, isError: boolean): void => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > maxBuffer) {
          finish(new Error("git output exceeds buffer limit"));
          return;
        }
        if (isError) {
          stderr += chunk;
        } else {
          stdout += chunk;
        }
      };
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => collect(chunk, false));
      child.stderr.on("data", (chunk: string) => collect(chunk, true));
      child.on("error", finish);
      child.on("close", (code) =>
        finish(
          code === 0 ? undefined : new Error(stderr || `git exited ${code}`),
        ),
      );
      writeSnapshot(child.stdin, stdin, finish);
    });
}

/** An early git exit can close the pipe while the snapshot is being written. */
function writeSnapshot(
  pipe: Writable,
  stdin: string | undefined,
  onError: (error: Error) => void,
) {
  pipe.on("error", onError);
  if (stdin !== undefined) {
    pipe.write(stdin);
  }
  pipe.end();
}
function spawnOptions(
  cwd: string,
  env: Readonly<Record<string, string>> | undefined,
): SpawnOptionsWithoutStdio {
  return env
    ? { cwd, stdio: "pipe", env: { ...process.env, ...env } }
    : { cwd, stdio: "pipe" };
}

/** Resolve the work tree when vscode.git has not opened the repository yet. */
export async function discoverGitRoot(
  cwd: string,
  runGit: GitBlameRunner,
  token?: Cancellation,
): Promise<string | undefined> {
  try {
    const { stdout } = await runGit({
      token,
      args: ["rev-parse", "--show-toplevel"],
      cwd,
      timeoutMs: 5000,
      maxBuffer: 4096,
    });
    const root = stdout.trim();
    return root.length > 0 ? root : undefined;
  } catch {
    return undefined;
  }
}

interface BlameOptions {
  token?: Cancellation | undefined;
  commitBodies?: Map<string, string>;
  cwd: string;
  relativePath: string;
  line: number;
  snapshot: GitBlameSnapshot;
  knownClean: boolean;
  generationAtStart: number;
  getGeneration(): number;
  runGit: GitBlameRunner;
  timeoutMs?: number;
}

export async function runBlameLine(
  options: BlameOptions,
): Promise<GitBlameLineResult> {
  const { line, snapshot, knownClean, generationAtStart, getGeneration } =
    options;
  if (
    !Number.isSafeInteger(line) ||
    line < 1 ||
    snapshot.contents.length === 0
  ) {
    return { status: "empty", repoGeneration: getGeneration() };
  }
  if (snapshot.contents.length > MAX_DIFF_CHARS) {
    return { status: "unavailable", repoGeneration: getGeneration() };
  }
  const args = ["blame", "--line-porcelain", "-L", `${line},${line}`];
  if (!knownClean) {
    // The snapshot on top of HEAD. No revision after it: Git before 2.41
    // refuses `--contents` with one ("cannot use --contents with final
    // commit object name"), and without one HEAD is the parent anyway.
    args.push("--contents", "-");
  }
  // With no explicit revision, git includes uncommitted worktree lines. A clean
  // editor snapshot only proves disk identity, not that disk equals HEAD.
  args.push("--", options.relativePath);
  try {
    const { stdout } = await options.runGit({
      args,
      token: options.token,
      cwd: options.cwd,
      timeoutMs: options.timeoutMs ?? 5000,
      ...(knownClean ? {} : { stdin: await blameContents(options) }),
    });
    const repoGeneration = getGeneration();
    if (repoGeneration !== generationAtStart) {
      return { status: "stale", repoGeneration };
    }
    const parsed = parseBlamePorcelain(stdout, line);
    if (parsed.status !== "ok") {
      return { ...parsed, repoGeneration };
    }
    const body = await commitBody(options, parsed.blame.commit);
    if (getGeneration() !== generationAtStart) {
      return { status: "stale", repoGeneration: getGeneration() };
    }
    return {
      status: "ok",
      blame: { ...parsed.blame, body },
      repoGeneration: getGeneration(),
    };
  } catch (error) {
    const repoGeneration = getGeneration();
    if (repoGeneration !== generationAtStart) {
      return { status: "stale", repoGeneration };
    }
    const isUntracked =
      error instanceof Error &&
      /no such path|no such ref|bad revision/.test(error.message);
    return {
      status: isUntracked ? "untracked" : "unavailable",
      repoGeneration,
    };
  }
}

/**
 * The snapshot as git should read it for `--contents`. The editor's text has
 * LF line endings, and git compares it with the committed blob after only
 * its own conversion (core.autocrlf, text attributes): a note committed with
 * CRLF endings, unconverted, would blame every line as not committed. Given
 * the working-tree file's endings, git converts the snapshot exactly as it
 * converts the file.
 */
async function blameContents(options: BlameOptions): Promise<string> {
  const { contents } = options.snapshot;
  if (contents.includes("\r")) {
    return contents;
  }
  const file = join(options.cwd, options.relativePath);
  return (await usesCrlf(file)) ? contents.replaceAll("\n", "\r\n") : contents;
}

/** Whether the file's first line ends in CRLF; false when it cannot be read. */
async function usesCrlf(file: string): Promise<boolean> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(file, "r");
    const { buffer, bytesRead } = await handle.read({
      buffer: Buffer.alloc(64 * 1024),
      position: 0,
    });
    const head = buffer.subarray(0, bytesRead);
    const newline = head.indexOf(10);
    return newline > 0 && head[newline - 1] === 13;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** Full commit body (`%b`); soft-fail to "" so the ghost still paints. */
async function commitBody(
  options: BlameOptions,
  commit: string,
): Promise<string> {
  const cache = options.commitBodies;
  const cached = cache?.get(commit);
  if (cached !== undefined) {
    return cached;
  }
  try {
    const { stdout } = await options.runGit({
      token: options.token,
      args: ["log", "-1", "--format=%b", commit],
      cwd: options.cwd,
      timeoutMs: Math.min(options.timeoutMs ?? 5000, 3000),
      // Byte floor for UTF-8: up to 4 bytes/char, then slice by characters.
      maxBuffer: MAX_BODY_CHARS * 4 + 64,
    });
    const body = stdout.trimEnd().slice(0, MAX_BODY_CHARS);
    if (cache && cache.size >= MAX_CACHED_BODIES) {
      cache.delete(cache.keys().next().value!);
    }
    cache?.set(commit, body);
    return body;
  } catch {
    return "";
  }
}
