import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { bridgeHost } from "../../../src/plugins/bridge/host";
import { ideContextHost } from "../../../src/plugins/ideContext/host";
import type { EditorPanel, Selections } from "../../../src/plugins/editor/api";
import { provideHostServices } from "../../../src/shared/host";
import { RpcError } from "../../../src/shared/rpc/lifecycle";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";

async function fixture(capture: Selections["capture"]) {
  const root = createRoot();
  const handlers = new Map<string, () => unknown>();
  const written: string[] = [];
  const panel = { id: "one", document: fakeDocument() } as EditorPanel;
  root.provide("editors", { active: () => panel } as never);
  root.provide("selections", { capture, validate: () => panel });
  const executed: string[] = [];
  const host = fakeHost({
    agentHost: {
      ideContextHost: () => ({
        listTabs: () => ({ visible: [], open: [] }),
        getDiagnostics: () => [],
      }),
    },
    hostCommands: {
      execute: async (id) => {
        executed.push(id);
      },
      register(id, run) {
        handlers.set(id, run);
        return () => void handlers.delete(id);
      },
    },
    hostDocuments: { fingerprint: () => "a".repeat(64) },
    clipboard: { write: async (text) => void written.push(text) },
  });
  provideHostServices(root, host);
  root.plugin(bridgeHost);
  root.plugin(ideContextHost);
  await root.settled();
  return {
    root,
    written,
    executed,
    host,
    run: (id: string) => handlers.get("vscodian.markdown." + id)!(),
  };
}
const selected = {
  id: "s",
  editorId: "one",
  documentId: "n",
  version: 1,
  isDirty: true,
  from: 0,
  to: 4,
  startLine: 1,
  endLine: 1,
  text: "note",
};

test("registered envelope command resolves to the captured selection", async (t) => {
  const f = await fixture(async () => selected);
  t.after(() => f.root.dispose());
  assert.equal(
    (
      (await f.run("bridge.envelope")) as
        { selection?: { text: string } } | undefined
    )?.selection?.text,
    "note",
  );
});

test("copy captures again once when typing changes the selection", async (t) => {
  let calls = 0;
  const f = await fixture(async () => {
    if (++calls === 1) {
      throw new RpcError("StaleSelection", "typing");
    }
    return selected;
  });
  t.after(() => f.root.dispose());
  await f.run("ideContext.copy");
  assert.equal(calls, 2);
  assert.match(f.written[0]!, /note/);
});

test("send can finish selection capture after the plugin stops", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const f = await fixture(async () => {
    await pending;
    return selected;
  });
  const sending = f.run("ideContext.send");
  await f.root.dispose();
  finish();
  await sending;
});

test("copy surfaces the second stale capture and preserves the clipboard", async (t) => {
  let calls = 0;
  const f = await fixture(async () => {
    calls++;
    throw new RpcError("StaleSelection", "typing");
  });
  t.after(() => f.root.dispose());
  await assert.rejects(async () => f.run("ideContext.copy"), {
    code: "StaleSelection",
  });
  assert.equal(calls, 2);
  assert.deepEqual(f.written, []);
});

test("bridge copy stops when its pending capture outlives the plugin", async () => {
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const f = await fixture(async () => {
    await wait;
    return selected;
  });
  const pending = f.run("bridge.copyEnvelope");
  await f.root.dispose();
  finish();
  await pending;
  assert.deepEqual(f.written, []);
});

test("send stops before clipboard and Claude when disposed during discovery", async () => {
  const f = await fixture(async () => selected);
  const environment = await f.host.agentHost.environment();
  f.host.agentHost.environment = async () => {
    await f.root.dispose();
    return {
      ...environment,
      target: "claudeCode",
      commands: new Set(["claude-vscode.editor.open"]),
    };
  };
  await f.run("ideContext.send");
  assert.deepEqual(
    {
      commands: f.executed.filter((id) => id !== "setContext"),
      writes: f.written,
    },
    { commands: [], writes: [] },
  );
});

for (const command of ["copy", "send"]) {
  test(`${command} preserves the clipboard when a stale selection becomes a caret`, async (t) => {
    const stale = new RpcError("StaleSelection", "typing");
    let captures = 0;
    const f = await fixture(async () => {
      if (++captures === 1) {
        throw stale;
      }
      return undefined;
    });
    t.after(() => f.root.dispose());
    await assert.rejects(
      async () => f.run(`ideContext.${command}`),
      (error) => error === stale,
    );
    assert.equal(captures, 2);
    assert.deepEqual(f.written, []);
    assert.deepEqual(
      f.executed.filter((id) => id !== "setContext"),
      [],
    );
  });
}
