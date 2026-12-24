import test from "node:test";
import assert from "node:assert/strict";
import {
  Compartment,
  EditorSelection,
  EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView, keymap, type ViewUpdate } from "@codemirror/view";
import { markdownLanguageSupport } from "../../markdown/dialect";
import { wrapSelection } from "./inline";
import { editorFocus, setEditorFocus } from "../../webview/ui/editor-focus";
import { pendingPairs } from "./pending-pair";

/** A note with carets at each `|`, and the keys and moves a reader makes. */
function note(doc: string) {
  const parts = doc.split("|");
  const tracking = new Compartment();
  let at = 0;
  let state = EditorState.create({
    doc: parts.join(""),
    selection: EditorSelection.create(
      parts
        .slice(0, -1)
        .map((part) => EditorSelection.cursor((at += part.length))),
    ),
    extensions: [
      markdownLanguageSupport(),
      pendingPairs,
      tracking.of(editorFocus),
      EditorState.allowMultipleSelections.of(true),
    ],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as EditorView;
  const update = async (spec: TransactionSpec) => {
    const startState = state;
    view.dispatch(spec);
    const selectionSet = !state.selection.eq(startState.selection);
    for (const listener of state.facet(EditorView.updateListener)) {
      listener({ view, startState, state, selectionSet } as ViewUpdate);
    }
    // Whoever moved the caret goes on with the positions it had.
    assert.equal(state.doc, startState.doc);
    await Promise.resolve();
  };
  return {
    run: (marker: string, fromKey = true) =>
      wrapSelection(marker, { fromKey })(view),
    type(text: string) {
      view.dispatch(state.replaceSelection(text));
    },
    /** A move of the caret, and what the note does once it is over. */
    async move(to: number) {
      await update({ selection: { anchor: to }, userEvent: "select" });
    },
    async toSourceMode() {
      await update({ effects: tracking.reconfigure([]) });
    },
    async focus(isFocused: boolean) {
      await update({ effects: setEditorFocus.of(isFocused) });
    },
    /** The pair's own binding, then the line break Enter goes on to make. */
    key(key: "Enter" | "Escape") {
      const taken = state
        .facet(keymap)
        .flat()
        .find((binding) => binding.key === key)!.run!(view);
      if (!taken && key === "Enter") {
        this.type("\n");
      }
      return taken;
    },
    shown() {
      let text = state.doc.toString();
      for (const { head } of [...state.selection.ranges].reverse()) {
        text = `${text.slice(0, head)}|${text.slice(head)}`;
      }
      return text;
    },
  };
}

test("an empty pair a format wrote goes when the caret leaves it", async () => {
  for (const marker of ["**", "*", "~~", "==", "`", "$"]) {
    const n = note("a | b");
    n.run(marker, false);
    assert.equal(n.shown(), `a ${marker}|${marker} b`);
    await n.move(0);
    assert.equal(n.shown(), "|a  b");
  }
});

test("an empty pair goes when the note loses the keyboard, not when it gets it", async () => {
  const n = note("a | b");
  // From the Command Palette, before the note has the keyboard back.
  n.run("**", false);
  await n.focus(true);
  assert.equal(n.shown(), "a **|** b");
  await n.focus(false);
  assert.equal(n.shown(), "a | b");
});

test("an empty pair survives a switch to Source mode, which does not track the focus", async () => {
  const n = note("a | b");
  await n.focus(true);
  n.run("**");
  await n.toSourceMode();
  assert.equal(n.shown(), "a **|** b");
});

test("a pair typed into, or typed by the reader, stays", async () => {
  const used = note("a | b");
  used.run("**");
  used.type("中");
  await used.move(0);
  assert.equal(used.shown(), "|a **中** b");
  const own = note("a **|** b");
  await own.move(0);
  assert.equal(own.shown(), "|a **** b");
});

test("Escape takes the empty pair out, and Enter drops it before the break", () => {
  const escaped = note("| x |");
  escaped.run("**");
  assert.equal(escaped.shown(), "**|** x **|**");
  assert.equal(escaped.key("Escape"), true);
  assert.equal(escaped.shown(), "| x |");
  assert.equal(escaped.key("Escape"), false);
  const entered = note("a |");
  entered.run("**");
  entered.key("Enter");
  assert.equal(entered.shown(), "a \n|");
});

test("Enter after typing in a hotkey's span steps past the closing marks", async () => {
  const n = note("- |");
  n.run("**");
  n.type("done");
  n.key("Enter");
  assert.equal(n.shown(), "- **done**\n|");
  // From a menu, or from inside the text, Enter breaks the line where it is.
  const menu = note("|");
  menu.run("**", false);
  menu.type("x");
  menu.key("Enter");
  assert.equal(menu.shown(), "**x\n|**");
  const inside = note("|");
  inside.run("**");
  inside.type("ab");
  await inside.move(3);
  inside.key("Enter");
  assert.equal(inside.shown(), "**a\n|b**");
});
