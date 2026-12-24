import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { findMatchTouches } from "./find-match";
import { renderInvalidations } from "./invalidation";
import {
  currentFindMatch,
  setFindOpen,
  showAllMatches,
} from "../../shared/note-find";
import { withFindBar } from "../../../test/unit/support/find-bar";

const doc = "aa Target bb target";

function searching(search: string, at = 0): EditorState {
  const state = EditorState.create({ doc, selection: { anchor: at } });
  return withFindBar(state, search);
}

test("the find match is the one the find bar stepped to, wherever the selection is", () => {
  assert.deepEqual(currentFindMatch(searching("target")), { from: 3, to: 9 });
  assert.deepEqual(currentFindMatch(searching("target", 4)), {
    from: 13,
    to: 19,
  });
  const moved = searching("target").update({
    selection: EditorSelection.cursor(0),
  }).state;
  assert.deepEqual(currentFindMatch(moved), { from: 3, to: 9 });
  assert.equal(currentFindMatch(searching("zebra")), null);
  assert.equal(currentFindMatch(searching("")), null);
});

test("an edit inside the current match drops it, and one around it carries it along", () => {
  const state = searching("target");
  const after = (from: number, to: number, insert: string) =>
    currentFindMatch(state.update({ changes: { from, to, insert } }).state);
  assert.deepEqual(after(0, 0, "xx "), { from: 6, to: 12 });
  // Just before it and just after it.
  assert.deepEqual(after(3, 3, "x"), { from: 4, to: 10 });
  assert.deepEqual(after(9, 9, "s"), { from: 3, to: 9 });
  // Text next to it deleted.
  assert.deepEqual(after(2, 3, ""), { from: 2, to: 8 });
  assert.deepEqual(after(9, 10, ""), { from: 3, to: 9 });
  assert.equal(after(5, 5, "x"), null);
  assert.equal(after(8, 10, ""), null);
});

test("closing the bar leaves no find match", () => {
  const closed = searching("target").update({
    effects: setFindOpen.of(false),
  }).state;
  assert.equal(currentFindMatch(closed), null);
});

test("every match Find all highlights touches, until the bar closes", () => {
  const state = searching("target").update({
    effects: showAllMatches.of([
      { from: 3, to: 9 },
      { from: 13, to: 19 },
    ]),
  }).state;
  assert.equal(findMatchTouches(state, 15, 16), true);
  assert.equal(findMatchTouches(state, 10, 12), false);
  const closed = state.update({ effects: setFindOpen.of(false) }).state;
  assert.equal(findMatchTouches(closed, 15, 16), false);
});

test("a find match touches ranges it overlaps or abuts, as the reveal rule's selection does", () => {
  const state = searching("target");
  assert.equal(findMatchTouches(state, 0, 2), false);
  assert.equal(findMatchTouches(state, 0, 3), true);
  assert.equal(findMatchTouches(state, 5, 6), true);
  assert.equal(findMatchTouches(state, 9, 12), true);
  assert.equal(findMatchTouches(state, 10, 12), false);
});

test("a caret move redraws none of the lines Find all already reveals", () => {
  const long = "target\n".repeat(3) + "end";
  const state = withFindBar(
    EditorState.create({ doc: long, selection: { anchor: long.length } }),
    "end",
  ).update({
    effects: showAllMatches.of([
      { from: 0, to: 6 },
      { from: 7, to: 13 },
    ]),
  }).state;
  const lines = renderInvalidations(
    state.update({ selection: { anchor: 15 } }),
  ).map(({ fromLine }) => fromLine);
  // Only where the caret was and is.
  assert.deepEqual(lines, [4, 3]);
});
