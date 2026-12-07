import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { SERVER_NAME } from "./constants";

export type Client = "claude" | "codex";

export function configPath(
  client: Client,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (client === "claude") {
    return path.resolve(
      homedir(),
      env.CLAUDE_CONFIG_DIR || ".",
      ".claude.json",
    );
  }
  return path.resolve(homedir(), env.CODEX_HOME || ".codex", "config.toml");
}

function table(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Unexpected MCP configuration format");
  }
  return value as Record<string, unknown>;
}

/** Only a missing file, table or key means the name is available. */
export async function readEntry(
  client: Client,
  file: string,
): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
  const root =
    client === "claude"
      ? JSON.parse(text)
      : (await import("smol-toml")).parse(text);
  const servers =
    table(root)[client === "claude" ? "mcpServers" : "mcp_servers"];
  return servers === undefined ? undefined : table(servers)[SERVER_NAME];
}

export function pointsToShim(
  value: unknown,
  command: string,
  shim: string,
): boolean {
  if (!value || typeof value !== "object") {
    return false;
  }
  const entry = table(value);
  return (
    entry.command === command &&
    Array.isArray(entry.args) &&
    entry.args.length === 1 &&
    entry.args[0] === shim
  );
}
