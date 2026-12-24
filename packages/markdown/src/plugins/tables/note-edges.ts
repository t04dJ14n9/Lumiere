import { Prec } from "@codemirror/state";
import type { ChangeSet, EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { typesText } from "../../webview/ui/typed-key";

// A table that starts or ends the note is drawn with no line outside it, so
// the browser has nowhere to put a caret there and typed text lands on the far
// side of the table. These add the missing line, as Obsidian does on a press.

function isTable(element: Element | null | undefined): element is HTMLElement {
  return element?.classList.contains("hybrid-table") === true;
}

function addLines(
  view: EditorView,
  changes: ChangeSet,
  selection: EditorSelection,
): void {
  view.dispatch({
    changes,
    selection,
    scrollIntoView: true,
    userEvent: "input",
  });
}

/** The first table on the page, if it starts at `at`. */
function firstTableAt(view: EditorView, at: number): Element | undefined {
  const table = view.contentDOM.querySelector(":scope > .hybrid-table");
  return table && view.posAtDOM(table) === at ? table : undefined;
}

/** A line the note lacks: where its break goes and where the caret then is. */
type MissingLine = { breakAt: number; caret: number };

function lineBelow(view: EditorView, y: number): MissingLine | undefined {
  const table = view.contentDOM.lastElementChild;
  if (!isTable(table) || y <= table.getBoundingClientRect().bottom) {
    return undefined;
  }
  const end = view.state.doc.length;
  return { breakAt: end, caret: end + 1 };
}

function lineAbove(view: EditorView, y: number): MissingLine | undefined {
  // The table that starts the note; the inline title may be drawn over it.
  const table = firstTableAt(view, 0);
  if (!table || y >= table.getBoundingClientRect().top) {
    return undefined;
  }
  return { breakAt: 0, caret: 0 };
}

/** The main button alone, on the note's own background rather than content. */
function isBackgroundPress(event: MouseEvent, view: EditorView): boolean {
  const hasModifier =
    event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;
  return event.button === 0 && !hasModifier && event.target === view.contentDOM;
}

/** A press above or below a table at an edge of the note opens a line there. */
export function pressBesideTable(event: MouseEvent, view: EditorView): boolean {
  if (view.state.readOnly || !isBackgroundPress(event, view)) {
    return false;
  }
  const line = lineBelow(view, event.clientY) ?? lineAbove(view, event.clientY);
  if (!line) {
    return false;
  }
  // The editor's own press would move the caret away from the new line.
  event.preventDefault();
  view.focus();
  view.dispatch({
    changes: { from: line.breakAt, insert: view.state.lineBreak },
    selection: { anchor: line.caret },
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

/**
 * The line breaks to add at the note's end so that typed text starts a block of
 * its own below a table there and does not become one of its rows.
 */
function breaksAtEnd(view: EditorView): string {
  const last = view.contentDOM.lastElementChild;
  if (isTable(last)) {
    return "\n\n";
  }
  const { doc } = view.state;
  const onEmptyLine = doc.line(doc.lines).length === 0;
  return onEmptyLine && isTable(last?.previousElementSibling) ? "\n" : "";
}

/**
 * Before typed or pasted text reaches a caret outside a table at an edge.
 * Says whether lines were added.
 */
export function separateFromTable(view: EditorView): boolean {
  const { state } = view;
  const hasCaretAt = (at: number) =>
    state.selection.ranges.some((range) => range.empty && range.head === at);
  if (state.readOnly) {
    return false;
  }
  const end = state.doc.length;
  if (hasCaretAt(end)) {
    const insert = breaksAtEnd(view);
    if (insert) {
      const changes = state.changes({ from: end, insert });
      addLines(view, changes, state.selection.map(changes, 1));
      return true;
    }
  }
  // At the start of a table, as when the note opens on one: at the top of the
  // note, or right below its properties.
  const before = state.selection.ranges.find(
    ({ empty, head }) =>
      empty &&
      state.doc.lineAt(head).from === head &&
      firstTableAt(view, head) !== undefined,
  );
  if (before) {
    const changes = state.changes({ from: before.head, insert: "\n\n" });
    addLines(view, changes, state.selection.map(changes, -1));
    return true;
  }
  return false;
}

/** Insert `text` as typing does, so that input handlers (auto pairing) run. */
function typeText(view: EditorView, text: string): void {
  const { from, to } = view.state.selection.main;
  const insert = () =>
    view.state.update(view.state.replaceSelection(text), {
      scrollIntoView: true,
      userEvent: "input.type",
    });
  const isHandled = view.state
    .facet(EditorView.inputHandler)
    .some((handle) => handle(view, from, to, text, insert));
  if (!isHandled) {
    view.dispatch(insert());
  }
}

/** The `beforeinput` side of `separateFromTable`. */
export function insertBesideTable(
  event: InputEvent,
  view: EditorView,
): boolean {
  const type = event.inputType;
  if (!type.startsWith("insert") || type === "insertCompositionText") {
    return false;
  }
  // The browser's own insertion after the added lines leaves the caret one
  // character short, so typed text is inserted here instead.
  if (!separateFromTable(view) || type !== "insertText" || !event.data) {
    return false;
  }
  event.preventDefault();
  typeText(view, event.data);
  return true;
}

/** The `paste` side of `separateFromTable`; the paste itself is left alone. */
export function pasteBesideTable(
  event: ClipboardEvent,
  view: EditorView,
): boolean {
  const data = event.clipboardData;
  const hasContent =
    !!data?.files.length ||
    ["text/plain", "text/html", "text/uri-list"].some((type) =>
      data?.getData(type),
    );
  if (hasContent) {
    separateFromTable(view);
  }
  return false;
}

const pointerKeyAndPaste = EditorView.domEventHandlers({
  mousedown: pressBesideTable,
  // Returning false leaves the insertion to the editor, at the new caret.
  keydown(event, view) {
    // An input method's first key: once it composes, the caret cannot move.
    if (event.keyCode === 229 && !view.composing) {
      separateFromTable(view);
    }
    return false;
  },
  paste: pasteBesideTable,
});

/**
 * A note that is only a table has no line on the page, and the browser types
 * nowhere without one, so the first key adds it.
 */
export function typeOnTableOnlyNote(
  event: KeyboardEvent,
  view: EditorView,
): boolean {
  const { contentDOM } = view;
  const hasLine = contentDOM.querySelector(":scope > .cm-line") !== null;
  if (!hasLine && event.target === contentDOM && typesText(event)) {
    separateFromTable(view);
  }
  return false;
}

// Vim's normal mode takes the key and refuses text in `beforeinput`, from the
// same slot as this plugin, so these handlers have to run after it.
const typing = Prec.default(
  EditorView.domEventHandlers({
    keydown: typeOnTableOnlyNote,
    beforeinput: insertBesideTable,
  }),
);

export const tableNoteEdges = [pointerKeyAndPaste, typing];
