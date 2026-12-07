import { stat, readFile } from "node:fs/promises";
import * as path from "node:path";

async function isFile(file: string): Promise<boolean> {
  return stat(file).then(
    (entry) => entry.isFile(),
    () => false,
  );
}

/** Windows npm installs a .cmd wrapper, which execFile cannot launch without
 * cmd.exe. Resolve the same package bin and pass its arguments directly. */
export async function windowsCli(
  client: "claude" | "codex",
  directories: string[],
) {
  for (const directory of directories.filter(path.isAbsolute)) {
    const executable = path.join(directory, client + ".exe");
    if (await isFile(executable)) {
      return { command: executable, script: undefined };
    }
    if (await isFile(path.join(directory, client + ".cmd"))) {
      const pkg =
        client === "claude" ? "@anthropic-ai/claude-code" : "@openai/codex";
      const root = path.join(directory, "node_modules", pkg);
      const { bin } = JSON.parse(
        await readFile(path.join(root, "package.json"), "utf8"),
      );
      const entry = path.resolve(
        root,
        typeof bin === "string" ? bin : bin[client],
      );
      if (entry.toLowerCase().endsWith(".exe")) {
        return { command: entry, script: undefined };
      }
      const node = path.join(directory, "node.exe");
      return { command: (await isFile(node)) ? node : "node", script: entry };
    }
  }
  throw Object.assign(new Error("CLI missing from PATH"), { code: "ENOENT" });
}
