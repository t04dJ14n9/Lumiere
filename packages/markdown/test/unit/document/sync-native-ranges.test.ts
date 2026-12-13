import test from "node:test";
import assert from "node:assert/strict";
import { collab, getSyncedVersion, sendableUpdates } from "@codemirror/collab";
import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { Session } from "../../../src/plugins/document/session";
import { Synchronizer } from "../../../src/plugins/document/sync";
import { protocol } from "../../../src/plugins/document/protocol";
import type { RecordPath } from "../../../src/shared/document/authority";
import type { SourceEdit } from "../../../src/shared/host";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

/** The view a panel holds: enough of EditorView for a Synchronizer and its caret. */
function panelView(clientID: string, doc: string, anchor: number): EditorView {
  let state = EditorState.create({
    doc,
    selection: { anchor },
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

const pad = (n: number) => String(n).padStart(4, "0");
const headingAt = (n: number) => `## Heading ${pad(n)}`;

test("two panels follow a bulk edit and its undo, both delivered as ranges, and keep their carets on their headings", async () => {
  const count = 120;
  const before = Array.from(
    { length: count },
    (_, n) => `${headingAt(n)}\n- [ ] task ${pad(n)}`,
  ).join("\n");
  const after = before.replaceAll("- [ ]", "- [x]");
  let text = before;
  const session = new Session(
    fakeDocument({ getText: () => text, eol: "\n", isDirty: false }),
    fakeHost(),
  );
  const paths: RecordPath[] = [];
  const authority = (
    session as unknown as {
      authority: { record: (...args: unknown[]) => RecordPath };
    }
  ).authority;
  const record = authority.record.bind(authority);
  authority.record = (...args: unknown[]) => {
    const path = record(...args);
    paths.push(path);
    return path;
  };

  const panels = [
    { id: "a", heading: 90 },
    { id: "b", heading: 30 },
  ].map(({ id, heading }) => {
    const view = panelView(id, before, before.indexOf(headingAt(heading)));
    const pair = rpcPair();
    const sync = new Synchronizer(view, pair.client, () => {});
    pair.client.on(protocol, "updates", (message) => sync.receive(message));
    session.attach(id, pair.host);
    return { id, heading, view, pair, sync };
  });
  await settle();

  const boxes: number[] = [];
  for (
    let at = before.indexOf("[ ]");
    at >= 0;
    at = before.indexOf("[ ]", at + 1)
  ) {
    boxes.push(at + 1);
  }
  const check = (expected: string) => {
    assert.equal(session.text, expected);
    for (const panel of panels) {
      assert.equal(panel.view.state.doc.toString(), expected, panel.id);
      assert.equal(
        getSyncedVersion(panel.view.state),
        session.version,
        panel.id,
      );
      assert.equal(sendableUpdates(panel.view.state).length, 0, panel.id);
      const head = panel.view.state.selection.main.head;
      assert.equal(
        panel.view.state.doc.sliceString(head, head + headingAt(0).length),
        headingAt(panel.heading),
        `${panel.id}'s caret stays on its heading`,
      );
    }
  };

  // The bulk edit as VS Code reports it: one range per box, last first.
  text = after;
  session.changed(
    boxes
      .map((at): SourceEdit => ({ from: at, to: at + 1, insert: "x" }))
      .reverse(),
  );
  await settle();
  check(after);

  // The undo, as VS Code reports it: the inverse ranges.
  text = before;
  session.changed(
    boxes
      .map((at): SourceEdit => ({ from: at, to: at + 1, insert: " " }))
      .reverse(),
  );
  await settle();
  check(before);

  assert.deepEqual(paths, ["native", "native"]);
  for (const panel of panels) {
    await panel.pair.dispose();
  }
});
