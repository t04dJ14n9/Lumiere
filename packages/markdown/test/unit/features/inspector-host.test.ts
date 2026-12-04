import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { commandsHost } from "../../../src/plugins/commands/host";
import { protocol } from "../../../src/plugins/commands/protocol";
import type { EditorPanel } from "../../../src/plugins/editor/api";
import { config } from "../../../src/plugins/editor/manifest";
import { provideHostServices } from "../../../src/shared/host";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("the host enforces the resource setting and active panel, and restores on either editor exit event", async () => {
  const root = createRoot();
  const rpc = rpcPair();
  let enabled = config.parse({}).expandInspector;
  let active = true;
  let hasPanel = true;
  const settingsListeners = new Set<() => void>();
  const ran: string[] = [];
  const panel = {
    id: "panel",
    document: fakeDocument(),
    rpc: rpc.host,
    active: () => active,
  } as EditorPanel;
  root.provide("editors", {
    all: () => [panel],
    active: () => (active ? panel : undefined),
    capture: async () => {
      throw new Error("unused");
    },
    restore: async () => {},
  });
  provideHostServices(
    root,
    fakeHost({
      settings: {
        onChange(listener) {
          settingsListeners.add(listener);
          return () => {
            settingsListeners.delete(listener);
          };
        },
        get: <T>(key: string, fallback: T, resource?: string) =>
          key === "editor.expandInspector" && resource === panel.document.uri
            ? (enabled as T)
            : fallback,
      },
      hostCommands: {
        async execute(id) {
          ran.push(id);
          if (id === "workbench.action.closePanel") {
            hasPanel = false;
          } else if (id === "workbench.action.focusPanel") {
            hasPanel = true;
          }
        },
      },
    }),
  );
  rpc.client.handle(protocol, "inspectorViewport", () => ({
    width: 1000,
    height: hasPanel ? 600 : 800,
  }));
  root.plugin(commandsHost, { features: [] });
  await root.settled();
  async function inspect() {
    rpc.client.notify(protocol, "inspector", { open: true });
    await tick();
  }
  await inspect();
  enabled = true;
  active = false;
  await inspect();
  assert.deepEqual(ran, []);
  active = true;
  await inspect();
  assert.equal(hasPanel, false);
  enabled = false;
  for (const listener of settingsListeners) {
    listener();
  }
  await tick();
  assert.equal(hasPanel, true);
  enabled = true;
  await inspect();
  assert.equal(hasPanel, false);
  active = false;
  root.emit("editor/activeChanged", undefined);
  await tick();
  assert.equal(hasPanel, true);
  active = true;
  await inspect();
  assert.equal(hasPanel, false);
  root.emit("editor/closed", panel);
  await tick();
  assert.equal(hasPanel, true);
  await root.dispose();
  await rpc.dispose();
});
