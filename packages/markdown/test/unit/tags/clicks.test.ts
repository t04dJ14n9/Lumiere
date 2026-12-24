import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  clickSearches,
  tagAt,
  tagFromEventTarget,
} from "../../../src/plugins/tags/webview";
import { characterAt, tagRangeAt } from "../../../src/plugins/tags/menu-tag";

test("as in Obsidian, a click on a tag searches for it; a Shift-click or a drag only selects", () => {
  const click = { button: 0, shiftKey: false };
  assert.equal(clickSearches(click, true, "tag"), true);
  assert.equal(clickSearches(click, true, "a/b"), true);
  assert.equal(clickSearches({ ...click, shiftKey: true }, true, "tag"), false);
  assert.equal(clickSearches({ ...click, button: 1 }, true, "tag"), false);
  // A drag that ends on the tag leaves a selection (or moves past the threshold).
  assert.equal(clickSearches(click, false, "tag"), false);
  assert.equal(clickSearches(click, true, undefined), false);
  assert.equal(clickSearches(click, true, "123"), false);
});

test("tagFromEventTarget ignores non-elements and unknown nodes (BH-050)", () => {
  assert.equal(tagFromEventTarget(null), undefined);
  assert.equal(tagFromEventTarget({} as EventTarget), undefined);
});

test("Follow Link finds the tag the caret is in or touches, as Obsidian's command searches it", () => {
  const state = EditorState.create({
    doc: "see #tag/x and #b, `#code` #123\n",
  });
  const at = (offset: number) => tagAt(state, offset);
  assert.equal(at(3), undefined);
  assert.equal(at(4), "tag/x");
  assert.equal(at(7), "tag/x");
  assert.equal(at(10), "tag/x");
  assert.equal(at(11), undefined);
  assert.equal(at(state.doc.toString().indexOf("#b") + 2), "b");
  assert.equal(at(state.doc.toString().indexOf("#code") + 2), undefined);
  assert.equal(at(state.doc.toString().indexOf("#123") + 2), undefined);
});

test("Edit Tag takes the whole tag the pointer is in, `#` excluded from its name", () => {
  const state = EditorState.create({ doc: "see #project/a here #b#c\n" });
  assert.deepEqual(tagRangeAt(state, 9), { from: 4, to: 14, tag: "project/a" });
  assert.equal(tagRangeAt(state, 17), undefined);
  assert.equal(tagRangeAt(state, 23)?.tag, "c");
});

test("the character under the pointer is found anywhere across a wide glyph", () => {
  // `😀W` drawn 20 pixels a glyph.
  const doc = EditorState.create({ doc: "😀W" }).doc;
  const starts = [0, 2, 3];
  const view = {
    state: { doc },
    // As CodeMirror: the nearest boundary, on either side of the glyph.
    posAtCoords: ({ x }: { x: number }) => starts[Math.round(x / 20)]!,
    coordsForChar: (pos: number) =>
      pos === 0
        ? { left: 0, right: 20 }
        : pos === 2
          ? { left: 20, right: 40 }
          : null,
  } as unknown as EditorView;
  for (const x of [1, 9, 11, 19]) {
    assert.equal(characterAt(view, { x, y: 5 }), 0, `x=${x}`);
    assert.equal(characterAt(view, { x: x + 20, y: 5 }), 2, `x=${x + 20}`);
  }
  // Past the end of the line, where the nearest boundary is still its last.
  assert.equal(characterAt(view, { x: 45, y: 5 }), undefined);
});
