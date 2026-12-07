import assert from "node:assert/strict";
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
        get: () => {
          setupReads++;
          return true as never;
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
