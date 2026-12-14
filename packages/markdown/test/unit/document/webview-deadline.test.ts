import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { documentWebview } from "../../../src/plugins/document/webview";
import type { ViewConnection } from "../../../src/plugins/document/view-connection";
import { protocol } from "../../../src/plugins/document/protocol";
import { rpcPair } from "../../support/rpc-pair";

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test("a host's save deadline reaches the panel's flush, which tells the host the edit is unsaved", async () => {
  const root = createRoot();
  const pair = rpcPair();
  root.provide("rpc", pair.client);
  root.plugin(documentWebview, { version: 0, clientID: "panel" });
  let connection!: ViewConnection;
  root.plugin({
    name: "panel-probe",
    inject: { required: ["document"] },
    apply(ctx) {
      connection = ctx.document as unknown as ViewConnection;
    },
  });
  await root.settled();
  // The host's push never returns, so the panel's edit stays unapplied.
  pair.host.handle(protocol, "push", () => new Promise<boolean>(() => {}));
  const reported: boolean[] = [];
  pair.host.on(protocol, "unsaved", ({ unsaved }) => {
    reported.push(unsaved);
  });
  const extensions = connection.extension;
  let state = EditorState.create({ doc: "note", extensions });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    hasFocus: true,
    dom: { addEventListener() {}, setAttribute() {} },
    dispatch(...trs: (Transaction | TransactionSpec)[]) {
      for (const tr of trs) {
        state = tr instanceof Transaction ? tr.state : state.update(tr).state;
      }
    },
  } as unknown as EditorView;
  const detach = connection.attach(view);
  try {
    view.dispatch({ changes: { from: 4, insert: "!" } });
    connection.pump();
    await settle();

    await assert.rejects(
      pair.host.call(protocol, "flush", {}, { timeout: 25 }),
    );
    await settle();

    assert.deepEqual(reported, [true]);
  } finally {
    detach();
    await pair.dispose();
  }
});
