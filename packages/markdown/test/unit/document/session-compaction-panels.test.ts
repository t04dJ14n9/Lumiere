import test from "node:test";
import assert from "node:assert/strict";
import { collab } from "@codemirror/collab";
import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { Session } from "../../../src/plugins/document/session";
import { Synchronizer } from "../../../src/plugins/document/sync";
import { protocol } from "../../../src/plugins/document/protocol";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

function panelView(clientID: string, doc: string): EditorView {
  let state = EditorState.create({
    doc,
    extensions: collab({ clientID, startVersion: 0 }),
  });
  return {
    get state() {
      return state;
    },
    get composing() {
      return false;
    },
    dispatch(...trs: (Transaction | TransactionSpec)[]) {
      for (const tr of trs) {
        state = tr instanceof Transaction ? tr.state : state.update(tr).state;
      }
    },
  } as unknown as EditorView;
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * A panel on the session. One that `applies` receives the host's updates and
 * acknowledges them, as a real panel does; one that does not never confirms
 * a revision, so the log must keep everything it may still need.
 */
function attachPanel(
  session: Session,
  id: string,
  text: string,
  applies: boolean,
) {
  const pair = rpcPair();
  if (applies) {
    const sync = new Synchronizer(panelView(id, text), pair.client, () => {});
    pair.client.on(protocol, "updates", (message) => sync.receive(message));
  }
  const detach = session.attach(id, pair.host);
  return { pair, detach };
}

test("the log drops revisions only once every attached panel has applied them, and a silent panel keeps them until it detaches", async () => {
  let text = "base";
  const session = new Session(
    fakeDocument({ getText: () => text, eol: "\n", isDirty: false }),
    fakeHost(),
  );
  const first = attachPanel(session, "first", text, true);
  const second = attachPanel(session, "second", text, true);
  const silent = attachPanel(session, "silent", text, false);

  for (let round = 0; round < 100; round++) {
    text = `base ${round}`;
    session.changed();
    await settle();
  }

  // The silent panel never applied revision 0, so it is still in the log.
  assert.doesNotThrow(() => session.mapOffsets(0, [0]));

  // Once it detaches, the panels that applied everything are all that is left.
  await silent.detach();
  await settle();
  assert.throws(() => session.mapOffsets(0, [0]), /Unknown document revision/);

  await first.detach();
  await second.detach();
  await first.pair.dispose();
  await second.pair.dispose();
  await silent.pair.dispose();
});
