import test from "node:test";
import assert from "node:assert/strict";
import {
  EditorSelection,
  EditorState,
  Transaction,
  type Extension,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  placeOpeningSelection,
  type OpeningSelection,
} from "../../../src/plugins/editor/opening-selection";
import {
  caretPlaced,
  editorFocus,
  placeCaret,
  restoredSelection,
  setEditorFocus,
  unplaceCaret,
} from "../../../src/webview/ui/editor-focus";
import {
  caretShowsSource,
  pointerSelection,
  pointerSelectionTracking,
  revealRanges,
  setPointerSelection,
  visualRevealFreeze,
} from "../../../src/webview/ui/pointer-selection";
import { withFindBar } from "../support/find-bar";
import { withDomAsync } from "../../support/jsdom-globals";

const doc = "aa **bold** bb";

function opened(selection = EditorSelection.single(0)): EditorState {
  return EditorState.create({
    doc,
    selection,
    extensions: [
      editorFocus,
      caretPlaced,
      pointerSelection,
      visualRevealFreeze,
    ],
  });
}

const after = (state: EditorState, ...specs: TransactionSpec[]) =>
  state.update(...specs).state;
const focus = (state: EditorState, hasFocus = true) =>
  after(state, { effects: setEditorFocus.of(hasFocus) });
const heads = (state: EditorState) =>
  revealRanges(state).map((range) => range.head);

test("without the focus no caret or selection reveals anything", () => {
  const placed = after(focus(opened()), {
    selection: EditorSelection.create([
      EditorSelection.cursor(5),
      EditorSelection.range(8, 14),
    ]),
  });
  assert.equal(revealRanges(placed).length, 1);
  const all = after(placed, { selection: { anchor: 0, head: doc.length } });
  assert.deepEqual(heads(all), [doc.length]);
  assert.deepEqual(heads(focus(placed, false)), []);
  assert.deepEqual(heads(focus(all, false)), []);
  assert.deepEqual(heads(focus(focus(all, false))), [doc.length]);
});

test("a note just opened reveals nothing until the caret is set or the text changes", () => {
  const state = focus(opened());
  assert.deepEqual(heads(state), []);
  assert.deepEqual(heads(after(state, { selection: { anchor: 0 } })), [0]);
  assert.deepEqual(heads(after(state, { effects: placeCaret.of(null) })), [0]);
  assert.deepEqual(
    heads(after(state, { changes: { from: 0, insert: "x" } })),
    [0],
  );
});

test("neither a restored position nor a change from outside places the caret", () => {
  const state = focus(opened());
  assert.deepEqual(
    heads(
      after(state, {
        selection: { anchor: 5 },
        annotations: restoredSelection.of(true),
      }),
    ),
    [],
  );
  assert.deepEqual(
    heads(
      after(state, {
        changes: { from: 0, insert: "x" },
        annotations: Transaction.remote.of(true),
      }),
    ),
    [],
  );
});

test("a find match reveals with or without the focus, a plain selection does not", () => {
  const match = EditorSelection.single(5, 9);
  const unfocused = focus(opened(match), false);
  assert.deepEqual(heads(unfocused), []);
  const found = withFindBar(unfocused, "bold");
  assert.deepEqual(heads(found), [9]);
  // In the note again, the caret reveals beside the match.
  const placed = after(focus(found), { selection: { anchor: 0 } });
  assert.deepEqual(heads(placed), [0, 9]);
});

test("a press holds what was revealed: nothing shows or hides until the release, not even for the focus", () => {
  // Pressing into an unfocused note: the old caret's source must not flash,
  // and the new one waits for the release.
  const unfocused = focus(after(opened(), { selection: { anchor: 5 } }), false);
  let state = after(unfocused, {
    effects: setPointerSelection(unfocused.selection),
  });
  state = focus(after(state, { selection: { anchor: 12 } }));
  assert.deepEqual(heads(state), []);
  assert.equal(caretShowsSource(state), false);
  assert.deepEqual(
    heads(after(state, { effects: setPointerSelection(null) })),
    [12],
  );
  // And a press that takes the focus away keeps what was on screen.
  const focused = focus(after(opened(), { selection: { anchor: 5 } }));
  const held = focus(
    after(focused, { effects: setPointerSelection(focused.selection) }),
    false,
  );
  assert.deepEqual(heads(held), [5]);
  // The find bar's match stays revealed through a press elsewhere.
  const found = withFindBar(focus(opened(), false), "bold");
  const pressed = after(
    after(found, { effects: setPointerSelection(found.selection) }),
    { selection: { anchor: 0 } },
  );
  assert.deepEqual(heads(pressed), [9]);
});

test("a caret forgotten by a press stays hidden until it is set again", () => {
  const placed = focus(after(opened(), { selection: { anchor: 5 } }), false);
  const pressed = focus(after(placed, { effects: unplaceCaret.of(null) }));
  assert.deepEqual(heads(pressed), []);
  assert.deepEqual(
    heads(after(pressed, { effects: placeCaret.of(null) })),
    [5],
  );
});

test("a match or a jump opens revealed once focused, a carried-over caret does not", () => {
  const place = (selection: OpeningSelection) => {
    let state = opened();
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: TransactionSpec) {
        state = state.update(spec).state;
      },
      // The whole note is in view.
      coordsAtPos: () => ({ top: 0, bottom: 20 }),
      scrollDOM: { getBoundingClientRect: () => ({ top: 0, bottom: 400 }) },
    } as unknown as EditorView;
    placeOpeningSelection(view, selection);
    return heads(focus(state));
  };
  assert.deepEqual(place({ anchor: 5, head: 9 }), [9]);
  // Go to Line in the text editor: the caret, and the line it had on top.
  assert.deepEqual(place({ anchor: 5, head: 5, topLine: 0 }), [5]);
  assert.deepEqual(
    place({ anchor: 5, head: 5, topLine: 0, isCarried: true }),
    [],
  );
  // The top of a note is where every note opens, not a place jumped to.
  assert.deepEqual(place({ anchor: 0, head: 0, topLine: 3 }), []);
});

/**
 * A primary press and release on `target`, in a note without the focus whose
 * caret was placed in the bold text. `focuses`: the press gives it the focus.
 */
async function pressUnfocused(
  html: string,
  target: string,
  focuses: boolean,
): Promise<number[]> {
  let heading: number[] = [];
  await withDomAsync(`<div>${html}</div>`, async (dom) => {
    let state = EditorState.create({
      doc: "a **bold** b",
      extensions: [pointerSelection, editorFocus, caretPlaced],
    });
    state = state.update({ selection: { anchor: 5 } }).state;
    const content = dom.document.querySelector("div")!;
    const listeners = new Map<string, (event: unknown) => void>();
    const listen = (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    };
    const page = {
      addEventListener: listen,
      activeElement: null,
      hasFocus: () => true,
    };
    const view = {
      get state() {
        return state;
      },
      hasFocus: false,
      contentDOM: content,
      dom: {
        addEventListener: listen,
        isConnected: true,
        ownerDocument: page,
      },
      dispatch(spec: TransactionSpec) {
        state = state.update(spec).state;
      },
    };
    // The last part is the plugin that ends the freeze.
    const tracking = (pointerSelectionTracking as Extension[]).at(-1);
    (tracking as unknown as { create(view: unknown): unknown }).create(view);
    listeners.get("mousedown")!({
      button: 0,
      target: content.querySelector(target),
    });
    view.hasFocus = focuses;
    assert.deepEqual(heads(state), []);
    listeners.get("mouseup")!({});
    await new Promise((resolve) => setTimeout(resolve, 5));
    // The focus arriving, or coming back after a press that gave none.
    heading = heads(focus(state));
  });
  return heading;
}

test("the release of a press into an unfocused note reveals at the new caret", async () => {
  // The press lands where the caret was.
  assert.deepEqual(
    await pressUnfocused('<p class="cm-line">text</p>', "p", true),
    [5],
  );
});

test("a press that sets no caret and gives no focus leaves the note as it was", async () => {
  const button = '<p class="cm-line"><button>Copy</button></p>';
  assert.deepEqual(await pressUnfocused(button, "button", false), [5]);
  // A drag over a rendered block's text freezes nothing, and ends the same.
  const prose =
    '<div class="hybrid-block hybrid-callout"><div class="markdown-rendered">' +
    "<em>prose</em></div></div>";
  assert.deepEqual(await pressUnfocused(prose, "em", false), [5]);
  // One that brings the focus must not show the old caret's source.
  assert.deepEqual(await pressUnfocused("<p>prose</p>", "p", true), []);
});
