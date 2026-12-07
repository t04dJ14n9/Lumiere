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
const missing = () =>
  Object.assign(new Error(), {
    code: 1,
    stderr: `No MCP server named "${name}"`,
  });

async function fixture(t: TestContext) {
  const folder = await mkdtemp(path.join(tmpdir(), "cli setup "));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const values = new Map<string, unknown>();
  const messages: string[] = [];
  const logs: string[] = [];
  const warnings: string[] = [];
  return {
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
    if (args.includes("get")) {
      throw missing();
    }
    return "[]";
  };
  await Promise.all([setupClients(options, run), setupClients(options, run)]);
  assert.deepEqual(options.messages, []);
  assert.deepEqual(options.logs, ["Added Lumiere MCP to Claude Code, Codex"]);
  assert.deepEqual(calls.slice(1), [
    ["claude", "mcp", "get", name],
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
    ["codex", "mcp", "list", "--json"],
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
    ["claude", "mcp", "get", name],
    ["codex", "mcp", "list", "--json"],
  ]);
  assert.match(options.warnings[0]!, /ENOENT/u);
});

test("a failed inspection never authorizes add; a failed runtime probe registers node without env", async (t) => {
  const options = await fixture(t);
  const adds: string[][] = [];
  await setupClients(options, async (command, args) => {
    if (command === process.execPath) {
      throw Error("editor unavailable");
    }
    if (command === "claude") {
      throw Error("configuration could not be read");
    }
    if (args.includes("list")) {
      return "[]";
    }
    adds.push(args);
    return "";
  });
  assert.deepEqual(adds, [["mcp", "add", name, "--", "node", options.shim]]);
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
