import test from "node:test";
import assert from "node:assert/strict";
import { collab } from "@codemirror/collab";
import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { InputGroups } from "../../../src/plugins/document/input-groups";
import { editGroup } from "../../../src/plugins/document/input-annotation";
import { protocol } from "../../../src/plugins/document/protocol";
import { Session } from "../../../src/plugins/document/session";
import { Synchronizer } from "../../../src/plugins/document/sync";
import {
  BURST_IDLE_MS,
  BURST_LIMIT_MS,
  burstWait,
} from "../../../src/plugins/document/typed-burst";
import type { TextEdit } from "../../../src/shared/host";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

const TIMERS = { apis: ["setTimeout", "Date"] } as const;

/**
 * A host note that counts the edits the workbench applies, one per push. Its
 * workbench refuses the next `refusals` edits.
 */
function hostNote(initial: string, refusals = 0) {
  let text = initial;
  let applied = 0;
  const landed: number[] = [];
  let refuse = refusals;
  const host = fakeHost({
    hostDocuments: {
      async apply(_document, edits: readonly TextEdit[]) {
        applied++;
        if (refuse > 0) {
          refuse--;
          return false;
        }
        for (const edit of [...edits].reverse()) {
          text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
        }
        landed.push(Date.now());
        session.changed();
        return true;
      },
    },
  });
  // A dirty note in one tab, so a close would ask to save held typing.
  const document = fakeDocument({ getText: () => text, tabs: 1 });
  const session = new Session(document, host);
  return {
    session,
    /** Show the note in this many tabs. */
    showIn(tabs: number) {
      (document as { tabs?: number }).tabs = tabs;
    },
    get text() {
      return text;
    },
    get pushes() {
      return applied;
    },
    /** Time between one landed push and the next. */
    gaps: () => landed.slice(1).map((at, index) => at - landed[index]!),
  };
}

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
    dom: { addEventListener() {}, setAttribute() {} },
    dispatch(...trs: (Transaction | TransactionSpec)[]) {
      for (const tr of trs) {
        state = tr instanceof Transaction ? tr.state : state.update(tr).state;
      }
    },
  } as unknown as EditorView;
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function connect(note: ReturnType<typeof hostNote>, isTyping: () => boolean) {
  const pair = rpcPair();
  const view = panelView(note.session.text);
  const sync = new Synchronizer(
    view,
    pair.client,
    () => {},
    () => 0,
  );
  sync.holdTyping(isTyping);
  pair.client.on(protocol, "updates", (message) => sync.receive(message));
  note.session.attach("panel", pair.host);
  return { pair, view, sync };
}

/** One keystroke of a Vim insert: a transaction in the insert's group. */
function typeKey(panel: ReturnType<typeof connect>, key: string): void {
  panel.view.dispatch({
    changes: { from: panel.view.state.doc.length, insert: key },
    annotations: editGroup.of("vim-0"),
  });
  panel.sync.pump();
}

test("burstWait ends a burst at its idle pause or its limit, whichever is first", () => {
  assert.equal(burstWait(0, 0, 0), BURST_IDLE_MS);
  assert.equal(burstWait(0, 0, BURST_IDLE_MS - 1), 1);
  assert.equal(burstWait(0, 0, BURST_IDLE_MS), 0);
  assert.equal(burstWait(0, 1000, 1400), 100);
  assert.equal(burstWait(0, 1499, 1499), 1);
  assert.equal(burstWait(0, 1499, BURST_LIMIT_MS), 0);
  // A key typed after the limit has passed goes at once.
  assert.equal(burstWait(0, 1700, 1700), 0);
  assert.equal(burstWait(0, 0, 10_000), 0);
});

test("the first key of a Vim insert is sent at once and the rest of its burst waits", async (t) => {
  t.mock.timers.enable(TIMERS);
  const note = hostNote("");
  const panel = connect(note, () => true);

  typeKey(panel, "a");
  await settle();
  assert.equal(note.pushes, 1);
  assert.equal(note.text, "a");

  typeKey(panel, "b");
  t.mock.timers.tick(500);
  typeKey(panel, "c");
  await settle();
  assert.equal(note.pushes, 1);
  assert.equal(note.text, "a");

  // The idle pause counts from the last key, not from the first held one.
  t.mock.timers.tick(BURST_IDLE_MS - 1);
  await settle();
  assert.equal(note.pushes, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(note.pushes, 2);
  assert.equal(note.text, "abc");
  await panel.pair.dispose();
});

test("typing that never pauses is sent BURST_LIMIT_MS after the last push landed", async (t) => {
  t.mock.timers.enable(TIMERS);
  const note = hostNote("");
  const panel = connect(note, () => true);

  // One key every 600 ms never pauses for BURST_IDLE_MS. The limit counts
  // from the last push, not the oldest held key, so pushes stay BURST_LIMIT_MS
  // apart and the 2 s autosave countdown never runs out mid-insert.
  typeKey(panel, "a");
  await settle();
  assert.equal(note.pushes, 1);
  // Ticks of 100 ms let each push land at the time it is sent.
  for (let at = 100; at <= 3 * BURST_LIMIT_MS; at += 100) {
    t.mock.timers.tick(100);
    if (at % 600 === 0) {
      typeKey(panel, "x");
    }
    await settle();
  }
  t.mock.timers.tick(BURST_IDLE_MS);
  await settle();
  assert.equal(
    note.text,
    `a${"x".repeat(Math.floor((3 * BURST_LIMIT_MS) / 600))}`,
  );
  assert.deepEqual(
    note.gaps().filter((gap) => gap > BURST_LIMIT_MS),
    [],
  );
  await panel.pair.dispose();
});

test("a refused first push is sent again at once, not held as a burst", async (t) => {
  t.mock.timers.enable(TIMERS);
  const note = hostNote("", 1);
  const panel = connect(note, () => true);

  typeKey(panel, "a");
  await settle();
  typeKey(panel, "b");
  // The retry is due at once; the idle pause is never reached.
  t.mock.timers.tick(1);
  await settle();
  assert.equal(note.text, "ab");
  await panel.pair.dispose();
});

test("Save, undo and the other flushes send a held burst at once", async () => {
  const note = hostNote("");
  const panel = connect(note, () => true);

  typeKey(panel, "a");
  await settle();
  typeKey(panel, "b");
  typeKey(panel, "c");
  await settle();
  assert.equal(note.pushes, 1);

  await panel.sync.flush();
  assert.equal(note.text, "abc");
  assert.equal(note.pushes, 2);
  await panel.pair.dispose();
});

test("after a flush such as a save, the next key of the same insert is sent at once", async (t) => {
  t.mock.timers.enable(TIMERS);
  const note = hostNote("");
  const panel = connect(note, () => true);

  typeKey(panel, "a");
  await settle();
  typeKey(panel, "b");
  await settle();
  await panel.sync.flush();

  // The note is clean after the flush, so this key must dirty it without a pause.
  typeKey(panel, "c");
  await settle();
  assert.equal(note.text, "abc");

  typeKey(panel, "d");
  await settle();
  assert.equal(note.text, "abc");
  await panel.pair.dispose();
});

test("with the note in a second tab, typing is not held", async () => {
  // Closing one of two tabs does not ask to save, so held typing would be lost.
  const note = hostNote("");
  note.showIn(2);
  const panel = connect(note, () => true);

  for (const key of "abc") {
    typeKey(panel, key);
    await settle();
  }
  assert.equal(note.pushes, 3);
  assert.equal(note.text, "abc");
  await panel.pair.dispose();
});

test("a first key that changes nothing does not start holding", async () => {
  // Vim's R over the same character: the host applies no edit, so the note may
  // still be clean and the next key must dirty it at once.
  const note = hostNote("a");
  const panel = connect(note, () => true);

  panel.view.dispatch({
    changes: { from: 0, to: 1, insert: "a" },
    annotations: editGroup.of("vim-0"),
  });
  panel.sync.pump();
  await settle();
  typeKey(panel, "b");
  await settle();
  assert.equal(note.text, "ab");
  await panel.pair.dispose();
});

test("typing that lands while a save is under way is not held", async () => {
  // The save may leave the note clean after this key, so the next one is sent.
  const note = hostNote("");
  const panel = connect(note, () => true);

  note.session.beginSave();
  typeKey(panel, "a");
  await settle();
  typeKey(panel, "b");
  await settle();
  assert.equal(note.text, "ab");

  note.session.markSaved(note.text);
  typeKey(panel, "c");
  await settle();
  typeKey(panel, "d");
  await settle();
  assert.equal(note.text, "abc");
  await panel.pair.dispose();
});

test("a group that is no longer typed is sent on the next pump", async () => {
  const note = hostNote("");
  let typing = true;
  const panel = connect(note, () => typing);

  typeKey(panel, "a");
  await settle();
  typeKey(panel, "b");
  await settle();
  assert.equal(note.pushes, 1);

  typing = false;
  panel.sync.pump();
  await settle();
  assert.equal(note.pushes, 2);
  assert.equal(note.text, "ab");
  await panel.pair.dispose();
});

test("a group is typing only while its own view is in Vim insert mode", () => {
  let insert = true;
  const groups = new InputGroups(() => ({ insertMode: insert }));
  const listeners = new Map<string, () => void>();
  const view = {
    hasFocus: true,
    dom: {
      addEventListener: (type: string, listener: () => void) =>
        listeners.set(type, listener),
    },
  } as unknown as EditorView;
  groups.attach(view);

  assert.equal(groups.isTypingInsert("vim-0"), true);
  assert.equal(groups.isTypingInsert("vim-1"), false);

  insert = false;
  assert.equal(groups.isTypingInsert("vim-0"), false);

  insert = true;
  listeners.get("pointerdown")!();
  assert.equal(groups.isTypingInsert("vim-0"), false);
  assert.equal(groups.isTypingInsert("vim-1"), true);
  groups.dispose();
});
