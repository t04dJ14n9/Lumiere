// The ready answer names the workspace folder that holds the note, which keys
// what the reader allows in the page (Mermaid's HTML labels) per workspace.
import assert from "node:assert/strict";
import test from "node:test";
import { createPanel } from "../../../src/plugins/editor/panel";
import { protocol } from "../../../src/plugins/editor/protocol";
import type { PanelShell } from "../../../src/shared/host";
import type {
  Documents,
  DocumentSession,
} from "../../../src/plugins/document/api";
import { Endpoint } from "../../../src/shared/rpc/endpoint";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";

async function ready(uri: string, folders: string[]) {
  let hostReceive = (_value: unknown) => {};
  let clientReceive = (_value: unknown) => {};
  const client = new Endpoint(
    {
      send: (value) => hostReceive(value),
      listen: (receive) => {
        clientReceive = receive;
        return () => {};
      },
    },
    {
      after(ms, callback) {
        const timer = setTimeout(callback, ms);
        return () => clearTimeout(timer);
      },
    },
  );
  const shell = {
    id: "panel",
    column: undefined,
    document: fakeDocument({ uri, getText: () => "" }),
    cspSource: "test",
    trusted: true,
    transport: {
      send: (value: unknown) => clientReceive(value),
      listen: (receive: (value: unknown) => void) => {
        hostReceive = receive;
        return () => {};
      },
    },
    active: () => true,
    reveal() {},
    dispose() {},
    setHTML() {},
    asset: (path: string) => `asset:${path}`,
    resource: (target: string) => target,
    onDispose: () => () => {},
    onState: () => () => {},
  } as unknown as PanelShell;
  const documents: Documents = {
    session: () =>
      ({
        text: "",
        version: 1,
        attach: () => () => {},
      }) as unknown as DocumentSession,
    release() {},
  };
  const host = fakeHost({
    settings: {
      get: (_key, fallback) => fallback,
      forNote: () => ({ preset: "obsidian", mode: "livePreview" }),
    },
    workspace: { folders: () => folders },
  });
  const panel = createPanel(shell, documents, host, {
    onClose() {},
    onState() {},
    configure() {},
  });
  const init = await client.call(protocol, "ready", {});
  await client.dispose();
  await panel.dispose();
  return init;
}

test("ready names the workspace folder that holds the note, the nearest when they nest", async () => {
  assert.equal(
    (await ready("file:///a/notes/x.md", ["file:///b", "file:///a"])).workspace,
    "file:///a",
  );
  assert.equal(
    (await ready("file:///a/sub/x.md", ["file:///a", "file:///a/sub"]))
      .workspace,
    "file:///a/sub",
  );
});

test("ready names no workspace for a note outside every folder", async () => {
  assert.equal(
    (await ready("file:///elsewhere/x.md", ["file:///a"])).workspace,
    "",
  );
  assert.equal((await ready("file:///elsewhere/x.md", [])).workspace, "");
});
