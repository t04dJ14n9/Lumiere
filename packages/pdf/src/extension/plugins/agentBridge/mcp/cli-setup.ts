import { execute } from "./cli-process";
import {
  configPath,
  pointsToShim,
  readEntry,
  type Client,
} from "./client-config";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import type { Memento } from "vscode";
import { t } from "@workshop/l10n";
import { windowsCli } from "./windows-cli";
import { SERVER_NAME } from "./constants";

const clients = ["claude", "codex"] as const;
interface Registration {
  client: Client;
  file: string;
  command: string;
  shim: string;
}
const names = { claude: "Claude Code", codex: "Codex" };
const completed = "agentBridge.cliSetupRan";
const owned = "agentBridge.addedClients";

type Run = (
  command: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
  canWrite?: () => boolean,
) => Promise<string>;

interface SetupOptions {
  state: Pick<Memento, "get" | "update">;
  shim: string;
  canWrite(): boolean;
  env?: NodeJS.ProcessEnv;
  warn(message: string): void;
  info(message: string): void;
}

const runCli: Run = async (command, args, env, canWrite) => {
  if (
    process.platform === "win32" &&
    (command === "claude" || command === "codex")
  ) {
    const program = await windowsCli(
      command,
      (process.env.PATH ?? "").split(";"),
    );
    command = program.command;
    if (program.script) {
      args = [program.script, ...args];
    }
  }
  if (canWrite && !canWrite()) {
    throw new Error("Bridge is no longer enabled in a trusted window");
  }
  return execute(command, args, env);
};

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
): Promise<Registration | undefined> {
  try {
    const file = configPath(client, options.env);
    if ((await readEntry(client, file)) !== undefined || !options.canWrite()) {
      return undefined;
    }
    const scope = client === "claude" ? ["--scope", "user"] : [];
    const env = runtime === "node" ? [] : ["--env", "ELECTRON_RUN_AS_NODE=1"];
    await run(
      client,
      [
        "mcp",
        "add",
        ...scope,
        SERVER_NAME,
        ...env,
        "--",
        runtime,
        options.shim,
      ],
      options.env,
      options.canWrite,
    );
    return { client, file, command: runtime, shim: options.shim };
  } catch (error) {
    options.warn(`MCP setup skipped ${client}: ${failureReason(error)}`);
    return undefined;
  }
}

/** A moved or translocated editor leaves its entries pointing at an executable that is gone. */
async function followMovedEditor(
  options: SetupOptions,
  run: Run,
): Promise<void> {
  const registrations =
    options.state.get<(Client | Registration)[]>(owned) ?? [];
  const moved = registrations.filter(
    (entry): entry is Registration =>
      typeof entry !== "string" &&
      entry.command !== "node" &&
      entry.command !== process.execPath &&
      entry.shim === options.shim,
  );
  if (!moved.length) {
    return;
  }
  // Windows restored together start together; one claim per executable path.
  const executable = createHash("sha256")
    .update(process.execPath)
    .digest("hex")
    .slice(0, 12);
  try {
    await writeFile(`${options.shim}.setup-${executable}`, "", {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return;
    }
    throw error;
  }
  const runtime = await editorRuntime(run, options.warn);
  if (runtime !== process.execPath) {
    return;
  }
  const kept = registrations.filter((entry) => !moved.some((m) => m === entry));
  for (const registration of moved) {
    const { client, file } = registration;
    try {
      const entry = await readEntry(client, file);
      if (
        file !== configPath(client, options.env) ||
        !pointsToShim(entry, registration.command, registration.shim) ||
        !options.canWrite()
      ) {
        kept.push(registration);
        continue;
      }
      const scope = client === "claude" ? ["--scope", "user"] : [];
      await run(
        client,
        ["mcp", "remove", ...scope, SERVER_NAME],
        options.env,
        options.canWrite,
      );
      const added = await addClient(client, options, run, runtime);
      if (added) {
        kept.push(added);
      }
    } catch (error) {
      options.warn(`MCP update failed for ${client}: ${failureReason(error)}`);
      kept.push(registration);
    }
  }
  await options.state.update(owned, kept);
}

export async function setupClients(
  options: SetupOptions,
  run: Run = runCli,
): Promise<void> {
  const { state, shim, warn, info } = options;
  if (state.get<boolean>(completed)) {
    await followMovedEditor(options, run);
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
  const added: Registration[] = [];
  for (const client of clients) {
    const entry = await addClient(client, options, run, runtime);
    if (entry) {
      added.push(entry);
      await state.update(owned, [...added]);
    }
  }
  info(
    added.length
      ? `Added Lumiere MCP to ${added.map(({ client }) => names[client]).join(", ")}`
      : "No new Lumiere MCP entries were added",
  );
}

export async function removeClients(
  options: Pick<
    SetupOptions,
    "state" | "warn" | "canWrite" | "env" | "shim"
  > & {
    notify(message: string): void;
  },
  run: Run = runCli,
): Promise<void> {
  const remaining = new Set(
    options.state.get<(Client | Registration)[]>(owned) ?? [],
  );
  for (const registration of remaining) {
    const legacy = typeof registration === "string";
    const client = legacy ? registration : registration.client;
    try {
      const file = configPath(client, options.env);
      if (!legacy && file !== registration.file) {
        options.warn(
          `MCP removal skipped ${client}: configuration location changed (${registration.file})`,
        );
        continue;
      }
      const entry = await readEntry(client, file);
      const matches = legacy
        ? ["node", process.execPath].some((command) =>
            pointsToShim(entry, command, options.shim),
          )
        : pointsToShim(entry, registration.command, registration.shim);
      if (!matches) {
        options.warn(
          `MCP removal left ${client} unchanged: entry is missing or no longer points to Lumiere's shim`,
        );
      } else if (options.canWrite()) {
        const scope = client === "claude" ? ["--scope", "user"] : [];
        await run(
          client,
          ["mcp", "remove", ...scope, SERVER_NAME],
          options.env,
          options.canWrite,
        );
      } else {
        options.warn(
          `MCP removal skipped ${client}: bridge disabled or workspace untrusted`,
        );
        continue;
      }
      remaining.delete(registration);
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
