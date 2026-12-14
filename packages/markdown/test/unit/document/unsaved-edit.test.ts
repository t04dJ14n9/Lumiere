import test from "node:test";
import assert from "node:assert/strict";
import { collab, sendableUpdates } from "@codemirror/collab";
import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { Session } from "../../../src/plugins/document/session";
import { Synchronizer } from "../../../src/plugins/document/sync";
import { protocol } from "../../../src/plugins/document/protocol";
import type { HostDocument, TextEdit } from "../../../src/shared/host";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";
import { RpcError } from "../../../src/shared/rpc/lifecycle";

/** The view a panel holds: enough of EditorView for a Synchronizer. */
function panelView(doc: string): EditorView {
  let state = EditorState.create({
    doc,
    extensions: collab({ clientID: "panel", startVersion: 0 }),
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

/** Waits until `done` holds: an ack or a retry takes some timer turns, not a fixed count. */
async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 500 && !done(); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/**
 * A note with one panel whose edit the host applies only when the test says
 * so, and whose status messages and VS Code status messages are recorded. A
 * panel's flush waits for its pending push, as a real panel's does.
 */
function notedSession(options: { uri?: string; retryDelay?: number } = {}) {
  let text = "note";
  let finishApply: ((applied: boolean) => void) | undefined;
  let applySettled = false;
  const shown: string[] = [];
  let cleared = 0;
  const host = fakeHost({
    hostDocuments: {
      apply(_document: HostDocument, edits: readonly TextEdit[]) {
        applySettled = false;
        finishApply = undefined;
        return new Promise<boolean>((resolve) => {
          finishApply = (applied) => {
            if (applySettled) {
              return;
            }
            applySettled = true;
            if (applied) {
              for (const edit of [...edits].reverse()) {
                text =
                  text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
              }
            }
            resolve(applied);
          };
        });
      },
    },
    dialogs: {
      statusMessage(message: string) {
        shown.push(message);
        return () => {
          cleared++;
        };
      },
    },
  });
  const session = new Session(
    fakeDocument({
      getText: () => text,
      uri: options.uri ?? "file:///vault/Note.md",
    }),
    host,
  );
  const view = panelView("note");
  const pair = rpcPair();
  const statuses: string[] = [];
  const sync = new Synchronizer(
    view,
    pair.client,
    (message) => statuses.push(message),
    () => options.retryDelay ?? 1_000_000,
  );
  pair.client.on(protocol, "updates", (message) => sync.receive(message));
  pair.client.handle(protocol, "flush", async (_params, token) => {
    await sync.flush(token);
    return true;
  });
  const detach = session.attach("panel", pair.host);
  return {
    session,
    text: () => text,
    shown: () => shown,
    cleared: () => cleared,
    statuses: () => statuses,
    /** The panel types a character and starts sending it. */
    type() {
      view.dispatch({ changes: { from: 4, insert: "!" } });
      sync.pump();
    },
    /** Let the host take the pending edit (or refuse it), as the workbench would. */
    applyPending(applied: boolean) {
      // Taken once used, so waitForApply sees the next apply, not this one.
      const finish = finishApply;
      finishApply = undefined;
      finish?.(applied);
    },
    async waitForApply() {
      for (let turn = 0; turn < 200 && !finishApply; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
      assert.ok(finishApply, "the host should have started applying the edit");
    },
    detach,
    view,
    /** Stops the panel's timers and its channel, whatever the test did. */
    async close() {
      sync.dispose();
      await pair.dispose();
    },
  };
}

test("a native save past its deadline clears Syncing and shows a status message until the edit lands", async () => {
  const note = notedSession();
  try {
    note.type();
    await note.waitForApply();

    await note.session.flush(undefined, Date.now() + 25);
    await settle();

    assert.equal(note.statuses().at(-1), "", "the panel stops showing Syncing");
    assert.deepEqual(note.shown(), [
      "Note.md is not saved yet: its latest edit has not reached the note.",
    ]);
    assert.equal(note.cleared(), 0);
    assert.equal(note.text(), "note", "the edit is not on disk yet");

    note.applyPending(true);
    await settle();

    assert.equal(note.text(), "note!");
    assert.equal(note.cleared(), 1, "the message clears when the edit lands");
  } finally {
    // Closing waits for the host's pending apply, so settle it first.
    note.applyPending(true);
    await note.close();
  }
});

test("a refused edit is not landed: the message stays while the panel retries", async () => {
  const note = notedSession();
  try {
    note.type();
    await note.waitForApply();
    await note.session.flush(undefined, Date.now() + 25);

    note.applyPending(false);
    await settle();

    assert.equal(note.shown().length, 1);
    assert.equal(note.cleared(), 0);
  } finally {
    await note.close();
  }
});

test("closing the panel that has the pending edit clears the message", async () => {
  const note = notedSession();
  try {
    note.type();
    await note.waitForApply();
    await note.session.flush(undefined, Date.now() + 25);
    await settle();
    assert.equal(note.shown().length, 1);

    // Closing waits for the host to finish the edit, so the message must
    // clear as the panel goes, not after the edit lands.
    const closing = note.detach();
    assert.equal(note.cleared(), 1);
    note.applyPending(true);
    await closing;
  } finally {
    note.applyPending(true);
    await note.close();
  }
});

test("a native save with nothing pending shows no message", async () => {
  const note = notedSession();
  try {
    await note.session.flush(undefined, Date.now() + 25);
    await settle();

    assert.deepEqual(note.shown(), []);
    assert.equal(sendableUpdates(note.view.state).length, 0);
  } finally {
    await note.close();
  }
});

test("a retried edit does not bring Syncing back while the note is unsaved", async () => {
  const note = notedSession({ retryDelay: 1 });
  try {
    note.type();
    await note.waitForApply();
    await note.session.flush(undefined, Date.now() + 25);
    await settle();
    const before = note.statuses().length;

    note.applyPending(false);
    await note.waitForApply();
    await settle();

    assert.ok(
      !note.statuses().slice(before).includes("Syncing…"),
      "the retry's push must not show Syncing while the edit is unsaved",
    );
    assert.equal(note.cleared(), 0);

    note.applyPending(true);
    await until(() => note.cleared() === 1);
    assert.equal(note.text(), "note!");
    assert.equal(note.cleared(), 1);
  } finally {
    note.applyPending(true);
    await note.close();
  }
});

test("an explicit save whose flush times out fails, and the message says the edit has not reached the note", async () => {
  const note = notedSession();
  try {
    note.type();
    await note.waitForApply();

    await assert.rejects(
      note.session.flush("panel", Date.now() + 25),
      (error: unknown) => error instanceof RpcError && error.code === "Timeout",
    );
    await settle();

    assert.deepEqual(note.shown(), [
      "Note.md is not saved yet: its latest edit has not reached the note.",
    ]);
    note.applyPending(true);
    await settle();
    assert.equal(note.cleared(), 1);
  } finally {
    note.applyPending(true);
    await note.close();
  }
});
