import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import type { Memento } from "vscode";
import { t } from "@workshop/l10n";
import { windowsCli } from "./windows-cli";
import { SERVER_NAME } from "./constants";

const clients = ["claude", "codex"] as const;
type Client = (typeof clients)[number];
const names = { claude: "Claude Code", codex: "Codex" };
const completed = "agentBridge.cliSetupRan";
const owned = "agentBridge.addedClients";

type Run = (
  command: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
) => Promise<string>;

interface SetupOptions {
  state: Pick<Memento, "get" | "update">;
  shim: string;
  warn(message: string): void;
  info(message: string): void;
}

const execute: Run = (command, args, env = process.env) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      {
        cwd: homedir(),
        env,
        shell: false,
        windowsHide: true,
        timeout: 10000,
        killSignal: "SIGKILL",
        maxBuffer: 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(Object.assign(error, { stderr }));
        } else {
          resolve(stdout);
        }
      },
    );
    child.stdin?.end();
  });

const runCli: Run = async (command, args, env) => {
  if (
    process.platform !== "win32" ||
    (command !== "claude" && command !== "codex")
  ) {
    return execute(command, args, env);
  }
  const program = await windowsCli(
    command,
    (process.env.PATH ?? "").split(";"),
  );
  if (program.script) {
    return execute(program.command, [program.script, ...args], env);
  }
  return execute(program.command, args, env);
};

async function hasEntry(client: Client, run: Run): Promise<boolean> {
  if (client === "codex") {
    const entries: unknown = JSON.parse(
      await run(client, ["mcp", "list", "--json"]),
    );
    if (
      !Array.isArray(entries) ||
      !entries.every((entry) => typeof entry?.name === "string")
    ) {
      throw new Error("Unexpected codex mcp list result");
    }
    return entries.some((entry) => entry.name === SERVER_NAME);
  }
  try {
    await run(client, ["mcp", "get", SERVER_NAME]);
    return true;
  } catch (error) {
    const failure = error as { code?: unknown; stderr?: string };
    if (
      failure.code === 1 &&
      failure.stderr?.includes(`No MCP server named "${SERVER_NAME}"`)
    ) {
      return false;
    }
    throw error;
  }
}

async function editorRuntime(
  run: Run,
  warn: SetupOptions["warn"],
): Promise<string> {
  // A terminal client will have none of the extension host's IPC or loader environment.
  try {
    const result = await run(
      process.execPath,
      ["-p", "process.versions.node"],
      {
        SystemRoot: process.env.SystemRoot,
        ELECTRON_RUN_AS_NODE: "1",
      },
    );
    if (result.trim() === process.versions.node) {
      return process.execPath;
    }
  } catch {
    // Some Electron distributions disable the run-as-Node fuse.
  }
  warn(
    "Editor runtime unavailable outside the extension host; registering node from PATH",
  );
  return "node";
}

function failureReason(error: unknown): string {
  // CLI output may include configuration details. Only log its status.
  return String(
    (error as NodeJS.ErrnoException)?.code ?? "unexpected response",
  );
}

async function addClient(
  client: Client,
  options: SetupOptions,
  run: Run,
  runtime: string,
): Promise<boolean> {
  try {
    if (await hasEntry(client, run)) {
      return false;
    }
    const scope = client === "claude" ? ["--scope", "user"] : [];
    const env = runtime === "node" ? [] : ["--env", "ELECTRON_RUN_AS_NODE=1"];
    await run(client, [
      "mcp",
      "add",
      ...scope,
      SERVER_NAME,
      ...env,
      "--",
      runtime,
      options.shim,
    ]);
    return true;
  } catch (error) {
    options.warn(`MCP setup skipped ${client}: ${failureReason(error)}`);
    return false;
  }
}

export async function setupClients(
  options: SetupOptions,
  run: Run = runCli,
): Promise<void> {
  const { state, shim, warn, info } = options;
  if (state.get<boolean>(completed)) {
    return;
  }
  // Two extension hosts can read the same globalState before either updates it.
  // Claim the one-time attempt next to the stable per-user shim.
  try {
    await writeFile(shim + ".setup", "", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return;
    }
    throw error;
  }
  await state.update(completed, true);
  const runtime = await editorRuntime(run, warn);
  const added: Client[] = [];
  for (const client of clients) {
    if (await addClient(client, options, run, runtime)) {
      added.push(client);
      await state.update(owned, [...added]);
    }
  }
  info(
    added.length
      ? `Added Lumiere MCP to ${added.map((client) => names[client]).join(", ")}`
      : "No new Lumiere MCP entries were added",
  );
}

export async function removeClients(
  options: Pick<SetupOptions, "state" | "warn"> & {
    notify(message: string): void;
  },
  run: Run = runCli,
): Promise<void> {
  const remaining = new Set(options.state.get<Client[]>(owned) ?? []);
  for (const client of remaining) {
    try {
      const scope = client === "claude" ? ["--scope", "user"] : [];
      await run(client, ["mcp", "remove", ...scope, SERVER_NAME]);
      remaining.delete(client);
      await options.state.update(owned, [...remaining]);
    } catch (error) {
      options.warn(`MCP removal failed for ${client}: ${failureReason(error)}`);
    }
  }
  options.notify(
    remaining.size
      ? t("MCP removal was incomplete. See the Lumiere output for details.")
      : t("Lumiere has no automatically added MCP entries left to remove."),
  );
}
