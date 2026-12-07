import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { test, type TestContext } from "node:test";
import "./support/install-fake-vscode";
import * as vscode from "./support/fake-vscode";
import { registerAgentBridge } from "../../src/extension/plugins/agentBridge/mcp/controller";
import type { RunningBridge } from "../../src/extension/plugins/agentBridge/mcp/server";
import { fakeDeps } from "./support/bridge-tools";

function activation(t: TestContext, isActivated = () => true) {
  const deps = fakeDeps();
  const open = new vscode.EventEmitter<never>();
  Object.assign(deps.panels, { onDidOpen: open.event });
  let loads = 0;
  let setupReads = 0;
  const controller = registerAgentBridge(
    {
      extensionUri: vscode.Uri.file("/extension") as never,
      globalStorageUri: vscode.Uri.file("/storage") as never,
      globalState: {
        get: (key: string) => {
          if (key === "agentBridge.cliSetupRan") {
            setupReads++;
            return true as never;
          }
          return undefined as never;
        },
        update: async () => {},
      },
      isActivated,
      deps,
      log: { info() {}, warn() {}, error: assert.fail },
    },
    async () => {
      loads++;
      return {
        startAgentBridge: async ({ shim }) =>
          ({ shim, dispose: async () => {} }) as RunningBridge,
      };
    },
  );
  t.after(() => controller.dispose());
  return { open, loads: () => loads, setupReads: () => setupReads };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

test("activation leaves the server bundle unloaded until the delay and an idle interval have passed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let utilization = 0.9;
  t.mock.method(performance, "eventLoopUtilization", () => ({ utilization }));
  const bridge = activation(t);
  t.mock.timers.tick(2999);
  await settled();
  assert.equal(bridge.loads(), 0);
  t.mock.timers.tick(1);
  await settled();
  assert.equal(bridge.loads(), 0);
  utilization = 0.1;
  t.mock.timers.tick(500);
  await settled();
  assert.equal(bridge.loads(), 1);
  assert.equal(bridge.setupReads(), 1);
});

test("a PDF open bypasses warm-up in a remote window and leaves CLI setup manual", async (t) => {
  vscode.env.remoteName = "ssh-remote";
  t.after(() => {
    vscode.env.remoteName = undefined;
  });
  const bridge = activation(t);
  bridge.open.fire(undefined as never);
  await settled();
  assert.equal(bridge.loads(), 1);
  assert.equal(bridge.setupReads(), 0);
});

test("manual setup starts the server before offering its snippet during warm-up", async (t) => {
  const register = vscode.commands.registerCommand;
  let copy: (() => Promise<void>) | undefined;
  t.mock.method(
    vscode.commands,
    "registerCommand",
    (id: string, command: () => Promise<void>) => {
      if (id === "lumiere.pdf.copyMcpSetup") {
        copy = command;
      }
      return register(id);
    },
  );
  const bridge = activation(t);
  const picker = t.mock.method(vscode.window, "showQuickPick", async () => {
    assert.equal(bridge.loads(), 1);
    return undefined;
  });
  await copy!();
  assert.equal(picker.mock.callCount(), 1);
});

test("an early PDF request waits for extension activation to finish before loading the bundle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let active = false;
  const bridge = activation(t, () => active);
  bridge.open.fire(undefined as never);
  await settled();
  t.mock.timers.tick(3000);
  await settled();
  assert.equal(bridge.loads(), 0);
  active = true;
  t.mock.timers.tick(100);
  await settled();
  assert.equal(bridge.loads(), 1);
});

test(
  "Remove MCP Setup still removes Lumiere's entries after the bridge is turned off",
  { skip: process.platform === "win32" },
  async (t) => {
    const folder = await mkdtemp(path.join(tmpdir(), "remove setup "));
    const saved = {
      PATH: process.env.PATH,
      dir: process.env.CLAUDE_CONFIG_DIR,
    };
    const shim = vscode.Uri.joinPath(
      vscode.Uri.file("/storage"),
      "bridge-stdio.js",
    ).fsPath;
    const file = path.join(folder, ".claude.json");
    await writeFile(
      file,
      JSON.stringify({
        mcpServers: {
          "agent-pdf-viewer": { command: "node", args: [shim] },
        },
      }),
    );
    const calls = path.join(folder, "calls");
    await writeFile(
      path.join(folder, "claude"),
      `#!/bin/sh\necho "$@" >> ${JSON.stringify(calls)}\n`,
    );
    await chmod(path.join(folder, "claude"), 0o755);
    process.env.PATH = `${folder}:${saved.PATH}`;
    process.env.CLAUDE_CONFIG_DIR = folder;
    const settings = vscode.workspace.getConfiguration("lumiere.pdf");
    await settings.update("agentBridge.enabled", false);
    t.after(async () => {
      process.env.PATH = saved.PATH;
      if (saved.dir === undefined) {
        delete process.env.CLAUDE_CONFIG_DIR;
      } else {
        process.env.CLAUDE_CONFIG_DIR = saved.dir;
      }
      await settings.update("agentBridge.enabled", true);
      await rm(folder, { recursive: true, force: true });
    });
    const register = vscode.commands.registerCommand;
    let remove: (() => Promise<void>) | undefined;
    t.mock.method(
      vscode.commands,
      "registerCommand",
      (id: string, command: () => Promise<void>) => {
        if (id === "lumiere.pdf.removeMcpSetup") {
          remove = command;
        }
        return register(id);
      },
    );
    const owned = [{ client: "claude", file, command: "node", shim }];
    const controller = registerAgentBridge(
      {
        extensionUri: vscode.Uri.file("/extension") as never,
        globalStorageUri: vscode.Uri.file("/storage") as never,
        globalState: {
          get: () => owned as never,
          update: async () => {},
        },
        deps: fakeDeps(),
        log: { info() {}, warn: assert.fail, error: assert.fail },
      },
      async () => assert.fail("unexpected server load"),
    );
    t.after(() => controller.dispose());
    t.mock.method(
      vscode.window,
      "showInformationMessage",
      async () => undefined,
    );
    await remove!();
    assert.equal(
      (await readFile(calls, "utf8")).trim(),
      "mcp remove --scope user agent-pdf-viewer",
    );
  },
);
