import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { markdownLanguageSupport } from "../../markdown/dialect";
import type { TableController } from "./controller";
import {
  bindTableFocus,
  focusAfterRemovedTable,
  noteTookTableFocus,
  resumeRetainedCell,
} from "./focus-lifetime";
import { activeTables } from "./state";

async function settle(): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await Promise.resolve();
  }
}

test("focus in the note leaves the table, even one unmounted off screen", async () => {
  const cell = {} as Node;
  const ownerDocument = { activeElement: null as unknown };
  const root = Object.assign(new EventTarget(), {
    isConnected: false,
    ownerDocument,
    classList: { add() {}, remove() {} },
    contains: (node: unknown) => node === cell,
  });
  const contentDOM = new EventTarget();
  let cleared = 0;
  bindTableFocus({
    root: root as unknown as HTMLElement,
    contentDOM: contentDOM as unknown as HTMLElement,
    signal: new AbortController().signal,
    clear: () => cleared++,
  });

  // The unmount itself blurs the table and leaves focus on the body.
  root.dispatchEvent(new Event("focusout"));
  await settle();
  assert.equal(cleared, 0, "scrolling a table away is not leaving it");

  // A command that hands focus back to the cell within the turn keeps it.
  ownerDocument.activeElement = contentDOM;
  contentDOM.dispatchEvent(new Event("focusin"));
  ownerDocument.activeElement = cell;
  await settle();
  assert.equal(cleared, 0);

  ownerDocument.activeElement = contentDOM;
  contentDOM.dispatchEvent(new Event("focusin"));
  await settle();
  assert.equal(cleared, 1, "a click into the note leaves the unmounted table");
});

test("detaching a table for scroll is not the user leaving it", () => {
  const outside = {} as Node;
  const inside = {} as Node;
  const root = {
    isConnected: false,
    contains(node: Node | null) {
      return node === inside;
    },
  };
  assert.equal(noteTookTableFocus(root, outside), false);
  root.isConnected = true;
  assert.equal(noteTookTableFocus(root, inside), false);
  assert.equal(noteTookTableFocus(root, outside), true);
  assert.equal(noteTookTableFocus(root, null), true);
});

test("a retained cell is focused only once connected, and only if nothing has focus", async () => {
  let focused = 0;
  const content = {
    isConnected: false,
    focus() {
      focused += 1;
    },
  };
  const body = {} as Element;
  const editorRoot = {} as Element;
  const findInput = {} as Element;
  const ownerDocument = {
    activeElement: body as Element | null,
    body,
    documentElement: {} as Element,
  };
  const root = {
    ownerDocument,
    classList: { add() {} },
  } as unknown as HTMLElement;
  const outer = { dom: editorRoot };
  const resume = (isActive = true) =>
    resumeRetainedCell(
      root,
      outer,
      { contentDOM: content as unknown as HTMLElement },
      isActive,
    );
  resume(false);
  await Promise.resolve();
  assert.equal(focused, 0, "an inactive table never takes focus");
  resume();
  await Promise.resolve();
  assert.equal(focused, 0, "focus waits until the widget is in the document");
  content.isConnected = true;
  for (const elsewhere of [findInput, {} as Element]) {
    ownerDocument.activeElement = elsewhere;
    resume();
    await Promise.resolve();
    assert.equal(focused, 0, "the find bar or the note keeps its focus");
  }
  ownerDocument.activeElement = body;
  resume();
  ownerDocument.activeElement = findInput;
  await Promise.resolve();
  assert.equal(focused, 0, "focus taken before the insert is kept too");
  for (const unclaimed of [body, editorRoot, null]) {
    ownerDocument.activeElement = unclaimed;
    resume();
    await Promise.resolve();
  }
  assert.equal(focused, 3);
});

test("shared vim status dialog focus does not leave the table", () => {
  const panel = {
    classList: { contains: (name: string) => name === "cm-vim-panel" },
    closest(selector: string) {
      return selector === ".cm-vim-panel" ? this : null;
    },
  } as unknown as Element;
  const input = {
    closest(selector: string) {
      return selector === ".cm-vim-panel" ? panel : null;
    },
  } as unknown as Element;
  const root = {
    isConnected: true,
    contains(_node: Node | null) {
      return false;
    },
  };
  assert.equal(
    noteTookTableFocus(root, input),
    false,
    "focus in the shared : / / ? bar stays with the cell session",
  );
  assert.equal(
    noteTookTableFocus(root, {} as Node),
    true,
    "ordinary note focus still leaves the table",
  );
});

test("focusout into the shared vim panel does not clear the table", async () => {
  const panel = {
    closest(selector: string) {
      return selector === ".cm-vim-panel" ? this : null;
    },
  } as unknown as Element;
  const ownerDocument = { activeElement: null as unknown };
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    ownerDocument,
    classList: { add() {}, remove() {} },
    contains: () => false,
  });
  const contentDOM = new EventTarget();
  let cleared = 0;
  bindTableFocus({
    root: root as unknown as HTMLElement,
    contentDOM: contentDOM as unknown as HTMLElement,
    signal: new AbortController().signal,
    clear: () => cleared++,
  });
  ownerDocument.activeElement = panel;
  root.dispatchEvent(new Event("focusout"));
  await settle();
  assert.equal(cleared, 0, "shared status dialog keeps the cell session");
});

test("the note takes the keyboard back from a table that a change removed", async () => {
  const table = "| a |\n| - |\n| 1 |";
  const focused = async (
    doc: string,
    { isActive = true, claimed = false, docChanged = true } = {},
  ) => {
    const state = EditorState.create({
      doc,
      selection: { anchor: 2 },
      extensions: [markdownLanguageSupport(), focusAfterRemovedTable],
    });
    const body = {};
    const page = { activeElement: claimed ? {} : body, body };
    let taken = 0;
    const view = {
      dom: { ownerDocument: page },
      focus: () => taken++,
    } as unknown as EditorView;
    if (isActive) {
      activeTables.set(view, {} as TableController);
    }
    for (const listener of state.facet(EditorView.updateListener)) {
      listener({ view, state, docChanged } as unknown as ViewUpdate);
    }
    await settle();
    return taken;
  };
  assert.equal(await focused("only text"), 1);
  // The caret is still in the table: it only scrolled away, or was redrawn.
  assert.equal(await focused(table), 0);
  assert.equal(await focused("only text", { claimed: true }), 0);
  assert.equal(await focused("only text", { isActive: false }), 0);
  assert.equal(await focused("only text", { docChanged: false }), 0);
});

test("focus moving between two controls of the table, as between menu items, does not leave it", async () => {
  const item = {} as Node;
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    // Between the two, the page's body has the focus.
    ownerDocument: { activeElement: {} },
    classList: { add() {}, remove() {} },
    contains: (node: Node | null) => node === item,
  });
  let cleared = 0;
  bindTableFocus({
    root: root as unknown as HTMLElement,
    contentDOM: new EventTarget() as unknown as HTMLElement,
    signal: new AbortController().signal,
    clear: () => cleared++,
  });
  root.dispatchEvent(
    Object.assign(new Event("focusout"), { relatedTarget: item }),
  );
  await settle();
  assert.equal(cleared, 0);
  root.dispatchEvent(
    Object.assign(new Event("focusout"), { relatedTarget: null }),
  );
  await settle();
  assert.equal(cleared, 1);
});
