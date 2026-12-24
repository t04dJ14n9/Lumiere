import test from "node:test";
import assert from "node:assert/strict";
import {
  openingEditorSelection,
  placeOpeningSelection,
} from "../../../src/plugins/editor/opening-selection";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

test("a Search range is the editor's opening selection", () => {
  assert.deepEqual(openingEditorSelection(100, { anchor: 9, head: 34 }), {
    anchor: 9,
    head: 34,
  });
});

test("a caret at the start is not an opening selection", () => {
  assert.equal(openingEditorSelection(100, { anchor: 0, head: 0 }), undefined);
  assert.equal(openingEditorSelection(100, undefined), undefined);
});

test("an opening selection is clamped to the note", () => {
  assert.deepEqual(openingEditorSelection(10, { anchor: 4, head: 40 }), {
    anchor: 4,
    head: 10,
  });
});

test("topLine identity is preserved on the opening selection", () => {
  assert.deepEqual(
    openingEditorSelection(200, { anchor: 40, head: 55, topLine: 12 }),
    { anchor: 40, head: 55, topLine: 12 },
  );
});

test("a caret at the start with topLine still opens (viewport pin)", () => {
  assert.deepEqual(
    openingEditorSelection(100, { anchor: 0, head: 0, topLine: 7 }),
    { anchor: 0, head: 0, topLine: 7 },
  );
});

/** A view 400 px high that shows `shown` lines, from the last line pinned to its top. */
function fakeView(doc: string, shown = Infinity) {
  let state = EditorState.create({ doc });
  const effects: ScrollEffect[] = [];
  const lineOf = (position: number) => state.doc.lineAt(position).number;
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      effects.push(...([spec.effects ?? []].flat() as ScrollEffect[]));
      state = state.update(spec).state;
    },
    scrollDOM: { getBoundingClientRect: () => ({ top: 0, bottom: 400 }) },
    coordsAtPos(position: number) {
      const row = lineOf(position) - lineOf(effects.at(-1)!.value.range.from);
      const top = (row * 400) / shown;
      return row > 2 * shown ? null : { top, bottom: top + 400 / shown };
    },
  } as unknown as EditorView;
  return { view, effects, state: () => state };
}

interface ScrollEffect {
  value: { range: { from: number; to: number; head: number }; y?: string };
}

test("placeOpeningSelection pins topLine to viewport start and keeps selection", () => {
  const doc = Array.from({ length: 20 }, (_, i) => `Line ${i}`).join("\n");
  const { view, effects, state } = fakeView(doc, 20);

  const topLine = 5;
  const anchor = state().doc.line(8).from;
  const head = state().doc.line(8).to;
  placeOpeningSelection(view, { anchor, head, topLine });

  assert.equal(state().selection.main.anchor, anchor);
  assert.equal(state().selection.main.head, head);
  assert.equal(effects.length, 1, "one scrollIntoView effect");
  // scrollIntoView normalizes the target to a SelectionRange.
  const effect = effects[0]!;
  assert.equal(
    effect.value.range.from,
    state().doc.line(topLine + 1).from,
    "scroll target is exactly the topLine (0-based → CM 1-based)",
  );
  assert.equal(effect.value.y, "start");
});

test("a pin that would leave the asked line out of view centres the line instead", () => {
  const doc = Array.from({ length: 400 }, (_, i) => `Line ${i}`).join("\n");
  // The text editor showed 38 lines from line 280; VSCodian's are taller.
  for (const shown of [28, 5]) {
    const { view, effects, state } = fakeView(doc, shown);
    const at = state().doc.line(316).from;
    placeOpeningSelection(view, { anchor: at, head: at, topLine: 279 });
    assert.equal(state().selection.main.head, at);
    assert.deepEqual(
      effects.map(({ value }) => [value.range.from, value.y]),
      [
        [state().doc.line(280).from, "start"],
        [at, "center"],
      ],
    );
  }
});

test("a caret carried over with the view does not move it", () => {
  const doc = Array.from({ length: 400 }, (_, i) => `Line ${i}`).join("\n");
  const { view, effects, state } = fakeView(doc, 28);
  const at = state().doc.line(316).from;
  placeOpeningSelection(view, {
    anchor: at,
    head: at,
    topLine: 279,
    isCarried: true,
  });
  assert.deepEqual(
    effects.map(({ value }) => value.y),
    ["start"],
  );
});

test("a range taller than the view opens at its start", () => {
  const doc = Array.from({ length: 700 }, (_, i) => `Line ${i}`).join("\n");
  for (const topLine of [undefined, 279]) {
    const { view, effects, state } = fakeView(doc, 28);
    const from = state().doc.line(316).from;
    const to = state().doc.line(600).to;
    placeOpeningSelection(view, {
      anchor: from,
      head: to,
      ...(topLine === undefined ? {} : { topLine }),
    });
    assert.equal(state().selection.main.head, to);
    // CodeMirror shows the end of the target's head when it cannot show both.
    const last = effects.at(-1)!.value;
    assert.deepEqual([last.range.head, last.y], [from, "center"]);
  }
});

test("an asked-for line is shown again once the blocks are drawn", () => {
  const doc = Array.from({ length: 400 }, (_, i) => `Line ${i}`).join("\n");
  const { view, effects, state } = fakeView(doc, 28);
  const at = state().doc.line(316).from;
  const show = placeOpeningSelection(view, { anchor: at, head: at })!;
  // A stand-in had no place for the line; the drawn table puts it elsewhere.
  view.coordsAtPos = () => ({ left: 0, right: 0, top: -900, bottom: -880 });
  show();
  assert.deepEqual(
    effects.map(({ value }) => [value.range.head, value.y]),
    [
      [at, "center"],
      [at, "center"],
    ],
  );
  view.dispatch({ selection: { anchor: 0 } });
  show();
  assert.equal(effects.length, 2, "not once the reader has moved the caret");
});
