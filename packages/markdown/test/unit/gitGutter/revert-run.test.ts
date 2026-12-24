import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { computeHunks } from "../../../src/plugins/gitGutter/hunks";
import {
  revertChanges,
  revertDisplayedHunks,
} from "../../../src/plugins/gitGutter/revert-run";
import { DiffSession } from "../../../src/plugins/gitGutter/session";

test("buffer change after click and before execute edits nothing", async () => {
  const session = new DiffSession("HEAD");
  const baseline = "old\n";
  let doc = "new\n";
  session.publish("file", baseline, doc);
  const held = computeHunks(baseline, EditorState.create({ doc }).doc)[0];
  assert.ok(held);
  let applied = 0;
  await revertDisplayedHunks({
    session,
    hunks: [held],
    fileUri: "file",
    baseline,
    docText: () => doc,
    hold: async () => {
      doc = "newer\n";
      session.noteDocument(doc);
      return true;
    },
    apply: () => {
      applied += 1;
      return true;
    },
  });
  assert.equal(applied, 0);
  assert.equal(doc, "newer\n");
});

test("a context edit before the debounce still reverts that hunk", async () => {
  const session = new DiffSession("HEAD");
  const baseline = "a\n\nold\n";
  let doc = "b\n\nnew\n";
  session.publish("file", baseline, doc);
  const held = computeHunks(baseline, EditorState.create({ doc }).doc)[1];
  assert.ok(held);
  doc = "bb\n\nnew\n";
  session.noteDocument(doc);
  let reverted = "";
  await revertDisplayedHunks({
    session,
    hunks: [held],
    fileUri: "file",
    baseline,
    docText: () => doc,
    hold: async () => true,
    apply: (validated) => {
      const state = EditorState.create({ doc });
      const changes = revertChanges(baseline, state, validated);
      assert.ok(changes);
      reverted = state.update({ changes }).state.doc.toString();
      return true;
    },
  });
  assert.equal(reverted, "bb\n\nold\n");
});

test("a payload edit before the debounce reverts nothing", async () => {
  const session = new DiffSession("HEAD");
  const baseline = "old\n";
  let doc = "new\n";
  session.publish("file", baseline, doc);
  const held = computeHunks(baseline, EditorState.create({ doc }).doc)[0];
  assert.ok(held);
  doc = "newer\n";
  session.noteDocument(doc);
  let applied = 0;
  await revertDisplayedHunks({
    session,
    hunks: [held],
    fileUri: "file",
    baseline,
    docText: () => doc,
    hold: async () => true,
    apply: () => {
      applied += 1;
      return true;
    },
  });
  assert.equal(applied, 0);
  assert.equal(doc, "newer\n");
});

test("a stable buffer reverts the validated hunk, not a later edit", async () => {
  const session = new DiffSession("HEAD");
  const baseline = "old\n";
  const doc = "new\n";
  session.publish("file", baseline, doc);
  const held = computeHunks(baseline, EditorState.create({ doc }).doc)[0];
  assert.ok(held);
  let reverted = "";
  await revertDisplayedHunks({
    session,
    hunks: [held],
    fileUri: "file",
    baseline,
    docText: () => doc,
    hold: async () => true,
    apply: (validated) => {
      const state = EditorState.create({ doc });
      const changes = revertChanges(baseline, state, validated);
      assert.ok(changes);
      reverted = state.update({ changes }).state.doc.toString();
      return true;
    },
  });
  assert.equal(reverted, "old\n");
});

/** Revert the first and last of three changes to `doc`, as one request. */
async function revertTwo(doc: string, editBeforeClick = doc) {
  const session = new DiffSession("HEAD");
  const baseline = "a\nkeep\nb\nkeep\nc\n";
  session.publish("file", baseline, doc);
  const [first, , last] = computeHunks(
    baseline,
    EditorState.create({ doc }).doc,
  );
  const now = editBeforeClick;
  const writes: string[] = [];
  const restored = await revertDisplayedHunks({
    session,
    hunks: [first!, last!],
    fileUri: "file",
    baseline,
    docText: () => now,
    hold: async () => true,
    apply: (validated) => {
      const state = EditorState.create({ doc: now });
      const changes = revertChanges(baseline, state, validated);
      assert.ok(changes);
      writes.push(state.update({ changes }).state.doc.toString());
      return true;
    },
  });
  return { restored, writes };
}

test("several hunks go back in one edit, leaving the others", async () => {
  assert.deepEqual(await revertTwo("A\nkeep\nB\nkeep\nC\n"), {
    restored: true,
    writes: ["a\nkeep\nB\nkeep\nc\n"],
  });
});

test("when one of several hunks is gone, none of them goes back", async () => {
  assert.deepEqual(
    await revertTwo("A\nkeep\nB\nkeep\nC\n", "A\nkeep\nB\nkeep\nD\n"),
    { restored: false, writes: [] },
  );
});

/** Revert a hunk held while the note read `shown`, once the note reads `now`. */
async function revertHeld(
  baseline: string,
  [shown, now]: readonly [string, string],
  index = 0,
): Promise<string> {
  const session = new DiffSession("HEAD");
  session.publish("file", baseline, shown);
  const held = computeHunks(baseline, EditorState.create({ doc: shown }).doc)[
    index
  ];
  assert.ok(held);
  session.noteDocument(now);
  let result = now;
  await revertDisplayedHunks({
    session,
    hunks: [held],
    fileUri: "file",
    baseline,
    docText: () => now,
    hold: async () => true,
    apply: (validated) => {
      const state = EditorState.create({ doc: now });
      const changes = revertChanges(baseline, state, validated);
      assert.ok(changes);
      result = state.update({ changes }).state.doc.toString();
      return true;
    },
  });
  return result;
}

test("reverting a change that has disappeared leaves the text alone", async () => {
  assert.equal(await revertHeld("a\nz", ["a\nnew\nz", "a\nz"]), "a\nz");
});

test("a line join next to a removal reverts only the real change", async () => {
  const joined = "a\nb c\n";
  assert.equal(await revertHeld("a\nb\nc\n", [joined, joined]), "a\nb\nc\n");
});

test("a held addition never retargets a different, larger change", async () => {
  const after = await revertHeld("A", ["X\nA\nY", "X\nA\nY\nA"], 1);
  assert.ok(after.startsWith("X\n"), `X was deleted: ${JSON.stringify(after)}`);
  assert.ok(["X\nA\nY\nA", "X\nA"].includes(after), after);
});
