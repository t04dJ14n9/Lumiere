import test from "node:test";
import assert from "node:assert/strict";
import {
  EditorState,
  type Extension,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { withSheetWindow } from "../../../test/support/sheet-window";
import {
  editorFocus,
  editorFocusTracking,
  focusChange,
  gutterKeepsFocus,
  setEditorFocus,
} from "./editor-focus";

/** A view whose keyboard focus is on an element that matches `selectors`. */
function view(
  wasFocused: boolean,
  focus: { note?: boolean; on?: string; window?: boolean },
): EditorView {
  const state = EditorState.create({ extensions: editorFocus }).update({
    effects: setEditorFocus.of(wasFocused),
  }).state;
  const activeElement = {
    closest: (selector: string) =>
      focus.on && selector.includes(focus.on) ? activeElement : null,
  };
  return {
    state,
    hasFocus: focus.note ?? false,
    dom: {
      ownerDocument: { activeElement, hasFocus: () => focus.window ?? true },
    },
  } as unknown as EditorView;
}

const change = (target: EditorView) =>
  focusChange(target).map((effect) => effect.value);

test("the note is focused while its own text has the keyboard, and not while a control has", () => {
  assert.deepEqual(change(view(false, { note: true })), [true]);
  assert.deepEqual(change(view(true, { note: true })), []);
  assert.deepEqual(change(view(true, { on: ".cm-table-cell" })), [false]);
  assert.deepEqual(change(view(true, {})), [false]);
});

test("an image's controls and the note's own menu take the focus without ending the reveal", () => {
  for (const on of [".embed-actions", ".image-inspector", ".editor-menu"]) {
    assert.deepEqual(change(view(true, { on })), [], on);
    // They keep it, they do not give it.
    assert.deepEqual(change(view(false, { on })), [], on);
  }
  // Another pane or window has the keyboard: a button left focused here does
  // not keep this note revealed, the open inspector does.
  assert.deepEqual(
    change(view(true, { on: ".embed-actions", window: false })),
    [false],
  );
  assert.deepEqual(
    change(view(true, { on: ".image-inspector", window: false })),
    [],
  );
});

test("a press in a gutter leaves the keyboard in the note", () => {
  withSheetWindow((window) => {
    const view = new EditorView({
      doc: "a",
      parent: document.body,
      extensions: [gutterKeepsFocus, lineNumbers()],
    });
    const isKept = (target: Element, button = 0) =>
      !target.dispatchEvent(
        new window.MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button,
        }),
      );
    const gutter = view.dom.querySelector(".cm-gutterElement")!;
    const isActive = (element: Element) => document.activeElement === element;
    // The find bar, say, keeps the keyboard.
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    assert.equal(isKept(gutter), true);
    assert.ok(isActive(field));
    // Nothing has it, as when the press closed the table cell that did.
    field.remove();
    assert.ok(isActive(document.body));
    assert.equal(isKept(gutter), true);
    assert.ok(isActive(view.contentDOM));
    // The right button opens VS Code's menu, which takes the focus anyway.
    assert.equal(isKept(gutter, 2), false);
    assert.equal(isKept(view.scrollDOM), false);
    view.destroy();
  });
});

test("focus events settle once, at the next frame, so a hop changes nothing", () => {
  let state = EditorState.create({ extensions: editorFocus }).update({
    effects: setEditorFocus.of(true),
  }).state;
  const frames: (() => void)[] = [];
  const listeners = new Map<string, () => void>();
  const changes: boolean[] = [];
  const view = {
    get state() {
      return state;
    },
    hasFocus: true,
    dom: {
      ownerDocument: {
        activeElement: null,
        hasFocus: () => true,
        addEventListener: (type: string, listener: () => void) => {
          listeners.set(type, listener);
        },
        removeEventListener() {},
        defaultView: {
          requestAnimationFrame: (frame: () => void) => frames.push(frame),
          cancelAnimationFrame() {},
        },
      },
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
      changes.push(state.field(editorFocus));
    },
  };
  const plugin = (editorFocusTracking as Extension[]).at(-1);
  (plugin as unknown as { create(view: unknown): unknown }).create(view);
  const frame = () => frames.splice(0).forEach((run) => run());
  frame();
  // A widget drawn again: the focus is away and back before the frame.
  view.hasFocus = false;
  listeners.get("focusout")!();
  view.hasFocus = true;
  listeners.get("focusin")!();
  assert.equal(frames.length, 1);
  frame();
  assert.deepEqual(changes, []);
  view.hasFocus = false;
  listeners.get("focusout")!();
  frame();
  assert.deepEqual(changes, [false]);
});
