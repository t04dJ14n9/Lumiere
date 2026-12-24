import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { documentTree } from "./document-tree";
import { inlineDecorations } from "./inline";
import {
  clickPositionSync,
  domCaretPosition,
  pointerDragPosition,
  shouldApplySettledPointerCorrection,
  shouldCorrectPointerClick,
} from "./click-position";

const docA = { length: 200 };
const docB = { length: 210 };

test("corrects empty same-line pointer clicks when DOM caret disagrees", () => {
  assert.equal(
    shouldCorrectPointerClick({
      empty: true,
      dragged: false,
      domPos: 40,
      selectionHead: 30,
      sameLine: true,
    }),
    true,
  );
});

test("does not correct drags, non-empty ranges, cross-line, or agreement", () => {
  const base = {
    empty: true,
    dragged: false,
    domPos: 40,
    selectionHead: 30,
    sameLine: true,
  };
  assert.equal(shouldCorrectPointerClick({ ...base, dragged: true }), false);
  assert.equal(shouldCorrectPointerClick({ ...base, empty: false }), false);
  assert.equal(shouldCorrectPointerClick({ ...base, sameLine: false }), false);
  assert.equal(
    shouldCorrectPointerClick({ ...base, domPos: undefined }),
    false,
  );
  assert.equal(
    shouldCorrectPointerClick({ ...base, selectionHead: 40 }),
    false,
  );
});

test("settled correction applies only after release when selection still matches CM head", () => {
  const candidate = { head: 100, domPos: 104, sameLine: true, doc: docA };
  assert.equal(
    shouldApplySettledPointerCorrection({
      dragged: false,
      candidate,
      currentEmpty: true,
      currentHead: 100,
      currentDoc: docA,
    }),
    true,
  );
});

test("settled correction does not run for drags (mousedown candidate must not apply)", () => {
  const candidate = { head: 100, domPos: 104, sameLine: true, doc: docA };
  // Initial select.pointer sees dragged===false and would have corrected under
  // the old code; after release with dragged latched, correction must not apply
  // so CM's mouse-selection anchor stays consistent.
  assert.equal(
    shouldApplySettledPointerCorrection({
      dragged: true,
      candidate,
      currentEmpty: true,
      currentHead: 100,
      currentDoc: docA,
    }),
    false,
  );
  assert.equal(
    shouldApplySettledPointerCorrection({
      dragged: false,
      candidate: null,
      currentEmpty: true,
      currentHead: 100,
      currentDoc: docA,
    }),
    false,
  );
});

test("settled correction yields when another owner moved the selection", () => {
  const candidate = { head: 100, domPos: 104, sameLine: true, doc: docA };
  // Mermaid fence restore (or similar) already moved caret off the CM click head.
  assert.equal(
    shouldApplySettledPointerCorrection({
      dragged: false,
      candidate,
      currentEmpty: true,
      currentHead: 2,
      currentDoc: docA,
    }),
    false,
  );
  // Already at the DOM offset.
  assert.equal(
    shouldApplySettledPointerCorrection({
      dragged: false,
      candidate,
      currentEmpty: true,
      currentHead: 104,
      currentDoc: docA,
    }),
    false,
  );
  // Non-empty range (drag selection still active).
  assert.equal(
    shouldApplySettledPointerCorrection({
      dragged: false,
      candidate,
      currentEmpty: false,
      currentHead: 100,
      currentDoc: docA,
    }),
    false,
  );
});

test("settled correction skips when doc identity changed during the press", () => {
  // Edit after head can leave currentHead numerically unchanged while stored
  // domPos is layout-stale; refuse rather than mapping across a reflow.
  const candidate = { head: 100, domPos: 104, sameLine: true, doc: docA };
  assert.equal(
    shouldApplySettledPointerCorrection({
      dragged: false,
      candidate,
      currentEmpty: true,
      currentHead: 100,
      currentDoc: docB,
    }),
    false,
  );
});

/** A line wrapped after offset 10, clicked past the end of its first row. */
function rowEndSelection(domPos: number | undefined) {
  const state = EditorState.create({
    doc: "x".repeat(20),
    extensions: [pointerDragPosition],
  });
  const view = {
    state,
    contentDOM: {
      ownerDocument: {
        caretRangeFromPoint: () =>
          domPos === undefined ? null : { startContainer: {}, startOffset: 0 },
      },
      contains: () => true,
    },
    posAtDOM: () => domPos,
    // No Live Preview drawing, so no hidden marks to step out of.
    plugin: () => null,
    posAtCoords: () => 10,
    posAndSideAtCoords: () => ({ pos: 10, assoc: -1 }),
    coordsAtPos: (pos: number, side: number) => {
      const top = pos > 10 || (pos === 10 && side > 0) ? 20 : 0;
      return { top, bottom: top + 18, left: 0, right: 0 };
    },
  } as unknown as EditorView;
  const press = { button: 0, detail: 1, clientX: 300, clientY: 9 };
  const style = state.facet(EditorView.mouseSelectionStyle)[0]!(
    view,
    press as MouseEvent,
  )!;
  return style.get(press as MouseEvent, false, false).main;
}

test("a press past a wrapped row's end keeps the caret on that row", () => {
  for (const domPos of [undefined, 10]) {
    const caret = rowEndSelection(domPos);
    assert.equal(caret.head, 10);
    assert.equal(caret.assoc, -1);
  }
});

test("a block's own DOM caret is ignored when the point is outside the block", () => {
  const shell = {
    nodeType: 1,
    closest: () => shell,
    getBoundingClientRect: () => ({ top: 100, bottom: 140 }),
  };
  const view = {
    contentDOM: {
      contains: () => true,
      ownerDocument: {
        caretRangeFromPoint: () => ({ startContainer: shell, startOffset: 0 }),
      },
    },
    posAtDOM: () => 7,
  } as unknown as EditorView;

  assert.equal(domCaretPosition(view, { clientX: 0, clientY: 120 }), 7);
  for (const clientY of [90, 160]) {
    assert.equal(domCaretPosition(view, { clientX: 0, clientY }), undefined);
  }
});

/** `a **bold** b` drawn with its marks hidden, and the caret after it. */
function drawnBold() {
  const doc = "a **bold** b\n\nend";
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(doc.length),
    extensions: [documentTree, pointerDragPosition],
  });
  const decorations = inlineDecorations(state, [{ from: 0, to: doc.length }]);
  return { state, plugin: () => ({ decorations }) };
}

test("a press at the edge of hidden marks selects from outside them", () => {
  const { state, plugin } = drawnBold();
  // The browser's caret lands before the "b", after the hidden `**`.
  const view = {
    state,
    plugin,
    contentDOM: {
      contains: () => true,
      ownerDocument: {
        caretRangeFromPoint: () => ({ startContainer: {}, startOffset: 0 }),
      },
    },
    posAtDOM: () => 4,
    posAndSideAtCoords: () => ({ pos: 4, assoc: 1 }),
  } as unknown as EditorView;
  const press = { button: 0, detail: 1 } as MouseEvent;
  const style = state.facet(EditorView.mouseSelectionStyle)[0]!(view, press)!;
  assert.equal(style.get(press, false, false).main.head, 2);
});

/** The selection plugin over `drawnBold`, and the events a press sends it. */
function selecting() {
  const drawn = drawnBold();
  let state = drawn.state;
  const listeners = new Map<string, (event: unknown) => void>();
  const listen = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
    removeEventListener() {},
  };
  const view = {
    get state() {
      return state;
    },
    plugin: drawn.plugin,
    dom: { ...listen, isConnected: true, ownerDocument: listen },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  };
  const sync = (
    clickPositionSync as unknown as {
      create(view: unknown): { update(update: unknown): void };
    }
  ).create(view);
  /** A press and release that selects `from` to `to`. */
  const press = async (
    event: { shiftKey?: boolean; moveTo?: number },
    [from, to]: [number, number],
  ) => {
    listeners.get("mousedown")!({
      button: 0,
      clientX: 0,
      clientY: 0,
      shiftKey: event.shiftKey,
    });
    if (event.moveTo !== undefined) {
      listeners.get("mousemove")!({ clientX: event.moveTo, clientY: 0 });
    }
    const transaction = state.update({
      selection: EditorSelection.single(from, to),
      userEvent: "select.pointer",
    });
    state = transaction.state;
    sync.update({
      selectionSet: true,
      transactions: [transaction],
      state,
    });
    listeners.get("mouseup")!({});
    await Promise.resolve();
    return [state.selection.main.from, state.selection.main.to];
  };
  return press;
}

test("a drag over a span's whole visible text takes its marks on release", async () => {
  const press = selecting();
  assert.deepEqual(await press({ moveTo: 80 }, [4, 8]), [2, 10]);
});

test("a Shift-click's selection takes the marks as a dragged one does", async () => {
  const press = selecting();
  assert.deepEqual(await press({ shiftKey: true }, [0, 8]), [0, 10]);
});
