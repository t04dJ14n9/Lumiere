import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import {
  setupClients,
  removeClients,
} from "../../src/extension/plugins/agentBridge/mcp/cli-setup";

import { windowsCli } from "../../src/extension/plugins/agentBridge/mcp/windows-cli";

const name = "agent-pdf-viewer";
async function fixture(t: TestContext) {
  const folder = await mkdtemp(path.join(tmpdir(), "cli setup "));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const values = new Map<string, unknown>();
  const messages: string[] = [];
  const logs: string[] = [];
  const warnings: string[] = [];
  return {
    env: { CODEX_HOME: folder, CLAUDE_CONFIG_DIR: folder },
    canWrite: () => true,
    shim: path.join(folder, "bridge stdio.js"),
    state: {
      get<T>(key: string, fallback?: T): T {
        return (values.get(key) ?? fallback) as T;
      },
      async update(key: string, value: unknown) {
        values.set(key, value);
      },
    },
    messages,
    logs,
    info: (message: string) => void logs.push(message),
    warnings,
    notify: (message: string) => void messages.push(message),
    warn: (message: string) => void warnings.push(message),
  };
}

test("first start registers missing entries once with discrete argv and removes them on request", async (t) => {
  const options = await fixture(t);
  const calls: string[][] = [];
  const run = async (
    command: string,
    args: string[],
    env?: NodeJS.ProcessEnv,
  ) => {
    calls.push([command, ...args]);
    if (command === process.execPath) {
      assert.equal(env?.ELECTRON_RUN_AS_NODE, "1");
      return process.versions.node;
    }
    assert.ok(["add", "remove"].includes(args[1]!));
    if (args.includes("add")) {
      const entry = { command: process.execPath, args: [options.shim] };
      if (command === "claude") {
        await writeFile(
          path.join(options.env.CLAUDE_CONFIG_DIR, ".claude.json"),
          JSON.stringify({ mcpServers: { [name]: entry } }),
        );
      } else {
        await writeFile(
          path.join(options.env.CODEX_HOME, "config.toml"),
          `[mcp_servers."${name}"]\ncommand=${JSON.stringify(entry.command)}\nargs=${JSON.stringify(entry.args)}`,
        );
      }
    }
    return "[]";
  };
  await Promise.all([setupClients(options, run), setupClients(options, run)]);
  assert.deepEqual(options.messages, []);
  assert.deepEqual(options.logs, ["Added Lumiere MCP to Claude Code, Codex"]);
  assert.deepEqual(calls.slice(1), [
    [
      "claude",
      "mcp",
      "add",
      "--scope",
      "user",
      name,
      "--env",
      "ELECTRON_RUN_AS_NODE=1",
      "--",
      process.execPath,
      options.shim,
    ],
    [
      "codex",
      "mcp",
      "add",
      name,
      "--env",
      "ELECTRON_RUN_AS_NODE=1",
      "--",
      process.execPath,
      options.shim,
    ],
  ]);
  calls.length = 0;
  await removeClients(options, run);
  await setupClients(options, run);
  assert.deepEqual(options.messages, [
    "Lumiere has no automatically added MCP entries left to remove.",
  ]);
  assert.deepEqual(calls, [
    ["claude", "mcp", "remove", "--scope", "user", name],
    ["codex", "mcp", "remove", name],
  ]);
});

test("an existing entry or an absent CLI is skipped without taking ownership", async (t) => {
  const options = await fixture(t);
  await writeFile(
    path.join(options.env.CODEX_HOME, "config.toml"),
    `mcp_servers = { "${name}" = { command = "other" } }`,
  );
  const calls: string[][] = [];
  const run = async (command: string, args: string[]) => {
    if (command === process.execPath) {
      return process.versions.node;
    }
    calls.push([command, ...args]);
    if (command === "claude") {
      throw Object.assign(new Error(), { code: "ENOENT" });
    }
    return JSON.stringify([{ name }]);
  };
  await setupClients(options, run);
  assert.deepEqual(options.messages, []);
  assert.deepEqual(options.logs, ["No new Lumiere MCP entries were added"]);
  await removeClients(options, run);
  assert.deepEqual(calls, [
    [
      "claude",
      "mcp",
      "add",
      "--scope",
      "user",
      name,
      "--env",
      "ELECTRON_RUN_AS_NODE=1",
      "--",
      process.execPath,
      options.shim,
    ],
  ]);
  assert.match(options.warnings[0]!, /ENOENT/u);
});

test("a failed inspection never authorizes add; a failed runtime probe registers node without env", async (t) => {
  const options = await fixture(t);
  await writeFile(
    path.join(options.env.CLAUDE_CONFIG_DIR, ".claude.json"),
    "{",
  );
  const adds: string[][] = [];
  await setupClients(options, async (command, args) => {
    if (command === process.execPath) {
      throw Error("editor unavailable");
    }
    adds.push([command, ...args]);
    return "";
  });
  assert.deepEqual(adds, [
    ["codex", "mcp", "add", name, "--", "node", options.shim],
  ]);
});

test("a Windows npm command uses the package entry directly, preserving paths with spaces", async (t) => {
  const options = await fixture(t);
  const dir = path.dirname(options.shim);
  const pkg = path.join(dir, "node_modules", "@openai", "codex");
  await mkdir(pkg, { recursive: true });
  await writeFile(path.join(dir, "codex.cmd"), "");
  await writeFile(
    path.join(pkg, "package.json"),
    JSON.stringify({ bin: { codex: "bin/codex.js" } }),
  );
  assert.deepEqual(await windowsCli("codex", [dir]), {
    command: "node",
    script: path.join(pkg, "bin", "codex.js"),
  });
  await writeFile(path.join(dir, "codex.exe"), "");
  assert.deepEqual(await windowsCli("codex", [dir]), {
    command: path.join(dir, "codex.exe"),
    script: undefined,
  });
});

test("a recorded setup skips all work even if the shim was refreshed in a new directory", async (t) => {
  const options = await fixture(t);
  await options.state.update("agentBridge.cliSetupRan", true);
  await setupClients(options, async () => assert.fail("setup ran again"));
  assert.deepEqual(options.messages, []);
  assert.deepEqual(options.warnings, []);
});

test("remove preserves replacements that change the command or the shim arguments", async (t) => {
  const options = await fixture(t);
  await setupClients(options, async () => process.versions.node);
  await writeFile(
    path.join(options.env.CLAUDE_CONFIG_DIR, ".claude.json"),
    JSON.stringify({
      mcpServers: { [name]: { command: "replacement", args: [options.shim] } },
    }),
  );
  await writeFile(
    path.join(options.env.CODEX_HOME, "config.toml"),
    `[mcp_servers.${name}]\ncommand=${JSON.stringify(process.execPath)}\nargs=["different.js"]`,
  );
  const calls: string[] = [];
  await removeClients(options, async (client) => {
    calls.push(client);
    return "";
  });
  assert.deepEqual(calls, []);
  assert.equal(
    options.warnings.filter((line) => line.includes("no longer points")).length,
    2,
  );
});

test("a disabled bridge between registrations prevents the next CLI write", async (t) => {
  const options = await fixture(t);
  const writes: string[] = [];
  await setupClients(options, async (client) => {
    if (client === process.execPath) {
      return process.versions.node;
    }
    writes.push(client);
    options.canWrite = () => false;
    return "";
  });
  assert.deepEqual(writes, ["claude"]);
});

test("ownership records the selected CODEX_HOME and removal respects a changed destination", async (t) => {
  const options = await fixture(t);
  await setupClients(options, async () => process.versions.node);
  const original = path.join(options.env.CODEX_HOME, "config.toml");
  const added = options.state.get<{ client: string; file: string }[]>(
    "agentBridge.addedClients",
  );
  assert.equal(added.find((entry) => entry.client === "codex")?.file, original);
  options.env.CODEX_HOME += "-another";
  await removeClients(options, async () => assert.fail("unexpected remove"));
  assert.ok(options.warnings.some((line) => line.includes(original)));
});

test(
  "timeout terminates a CLI descendant that inherited its output",
  { skip: process.platform === "win32" },
  async (t) => {
    const { execute } =
      await import("../../src/extension/plugins/agentBridge/mcp/cli-process");
    const { readFile } = await import("node:fs/promises");
    const options = await fixture(t);
    const marker = path.join(path.dirname(options.shim), "heartbeat");
    const descendant =
      'const fs=require("node:fs");setInterval(()=>fs.appendFileSync(process.argv[1],"x"),20).unref();setTimeout(()=>{},3000)';
    const parent =
      'require("node:child_process").spawn(process.execPath,["-e",process.argv[1],process.argv[2]],{stdio:"inherit"}).unref()';
    await assert.rejects(
      execute(
        process.execPath,
        ["-e", parent, descendant, marker],
        process.env,
        800,
      ),
      { code: "ETIMEDOUT" },
    );
    const before = await readFile(marker, "utf8");
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(await readFile(marker, "utf8"), before);
  },
);

test("a moved editor re-registers its own entries with the new executable and leaves others alone", async (t) => {
  const options = await fixture(t);
  const old = "/Volumes/Downloads/Code.app/Contents/MacOS/Electron";
  const claudeFile = path.join(options.env.CLAUDE_CONFIG_DIR, ".claude.json");
  await writeFile(
    claudeFile,
    JSON.stringify({
      mcpServers: { [name]: { command: old, args: [options.shim] } },
    }),
  );
  const codexFile = path.join(options.env.CODEX_HOME, "config.toml");
  await writeFile(
    codexFile,
    `[mcp_servers."${name}"]\ncommand="replacement"\nargs=[${JSON.stringify(options.shim)}]`,
  );
  await options.state.update("agentBridge.cliSetupRan", true);
  await options.state.update("agentBridge.addedClients", [
    { client: "claude", file: claudeFile, command: old, shim: options.shim },
    { client: "codex", file: codexFile, command: old, shim: options.shim },
  ]);
  const calls: string[][] = [];
  const run = async (command: string, args: string[]) => {
    if (command === process.execPath) {
      return process.versions.node;
    }
    calls.push([command, ...args]);
    if (args[1] === "remove") {
      await writeFile(claudeFile, "{}");
    }
    if (args[1] === "add") {
      await writeFile(
        claudeFile,
        JSON.stringify({
          mcpServers: {
            [name]: { command: process.execPath, args: [options.shim] },
          },
        }),
      );
    }
    return "";
  };
  await Promise.all([setupClients(options, run), setupClients(options, run)]);
  assert.deepEqual(calls, [
    ["claude", "mcp", "remove", "--scope", "user", name],
    [
      "claude",
      "mcp",
      "add",
      "--scope",
      "user",
      name,
      "--env",
      "ELECTRON_RUN_AS_NODE=1",
      "--",
      process.execPath,
      options.shim,
    ],
  ]);
  const owned = options.state.get<{ client: string; command: string }[]>(
    "agentBridge.addedClients",
  );
  assert.deepEqual(
    owned.map(({ client, command }) => [client, command]).sort(),
    [
      ["claude", process.execPath],
      ["codex", old],
    ],
  );
});
