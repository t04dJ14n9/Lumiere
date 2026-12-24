import test from "node:test";
import assert from "node:assert/strict";
import {
  EditorState,
  type Extension,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  insertBesideTable,
  pasteBesideTable,
  pressBesideTable,
  separateFromTable,
  typeOnTableOnlyNote,
} from "./note-edges";

const table = "| a |\n| - |\n| 1 |";

function block(isTable: boolean, previous?: unknown) {
  return {
    classList: { contains: () => isTable },
    previousElementSibling: previous,
    getBoundingClientRect: () => ({ top: 100, bottom: 200 }),
  };
}

/** A note drawn as `blocks`, its first table at `tableFrom`. */
function viewOf(
  doc: string,
  blocks: ReturnType<typeof block>[],
  { tableFrom = 0, readOnly = false, extensions = [] as Extension } = {},
) {
  let state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [EditorState.readOnly.of(readOnly), extensions],
  });
  const view = {
    get state() {
      return state;
    },
    contentDOM: {
      lastElementChild: blocks.at(-1),
      querySelector: () => blocks.find((item) => item.classList.contains()),
    },
    posAtDOM: () => tableFrom,
    focus() {},
    dispatch(spec: TransactionSpec | Transaction) {
      state =
        "state" in spec
          ? spec.state
          : state.update(spec as TransactionSpec).state;
    },
  };
  return view as unknown as EditorView;
}

const shown = (view: EditorView) => [
  view.state.doc.toString(),
  view.state.selection.main.head,
];

function press(
  view: EditorView,
  clientY: number,
  overrides: Partial<MouseEvent> = {},
) {
  return pressBesideTable(
    {
      button: 0,
      clientY,
      target: view.contentDOM,
      preventDefault() {},
      ...overrides,
    } as unknown as MouseEvent,
    view,
  );
}

test("a press beside a table at an edge of the note opens a line there", () => {
  const below = viewOf("text\n\n" + table, [block(false), block(true)], {
    tableFrom: 6,
  });
  assert.equal(press(below, 250), true);
  assert.deepEqual(shown(below), [
    "text\n\n" + table + "\n",
    below.state.doc.length,
  ]);

  const above = viewOf(table, [block(true)]);
  assert.equal(press(above, 50), true);
  assert.deepEqual(shown(above), ["\n" + table, 0]);
});

test("a press on the table, or in a read-only note, changes nothing", () => {
  assert.equal(press(viewOf(table, [block(true)]), 150), false);
  const readOnly = viewOf(table, [block(true)], { readOnly: true });
  assert.equal(press(readOnly, 250), false);
  separateFromTable(readOnly);
  assert.equal(readOnly.state.doc.toString(), table);
});

test("only a plain press on the note's background opens a line", () => {
  const others: Partial<MouseEvent>[] = [
    { button: 1 },
    { button: 2 },
    { shiftKey: true },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { target: {} as EventTarget },
  ];
  for (const other of others) {
    const view = viewOf(table, [block(true)]);
    assert.equal(press(view, 250, other), false);
    assert.equal(press(view, 50, other), false);
    assert.equal(view.state.doc.toString(), table);
  }
});

test("a table with a line outside it gets no other on a press", () => {
  const before = viewOf("text\n\n" + table, [block(false), block(true)], {
    tableFrom: 6,
  });
  assert.equal(press(before, 50), false);

  const after = viewOf(table + "\n", [block(true), block(false)]);
  assert.equal(press(after, 250), false);
});

test("the press focuses the editor and makes one edit, scrolled to", () => {
  const view = viewOf(table, [block(true)]);
  const calls: unknown[] = [];
  view.focus = () => calls.push("focus");
  const dispatch = view.dispatch.bind(view);
  view.dispatch = (...specs: unknown[]) => {
    const spec = specs[0] as TransactionSpec;
    calls.push([spec.scrollIntoView, spec.userEvent]);
    dispatch(spec);
  };
  press(view, 250);
  assert.deepEqual(calls, ["focus", [true, "input"]]);
});

test("text typed at the end of a note does not join a table there", () => {
  const atTable = viewOf(table, [block(true)]);
  separateFromTable(atTable);
  assert.deepEqual(shown(atTable), [table + "\n\n", table.length + 2]);

  const onTable = block(true);
  const below = viewOf(table + "\n", [onTable, block(false, onTable)]);
  separateFromTable(below);
  assert.deepEqual(shown(below), [table + "\n\n", table.length + 2]);

  const prose = viewOf("text\n", [block(false), block(false, block(false))]);
  separateFromTable(prose);
  assert.equal(prose.state.doc.toString(), "text\n");
});

test("text typed before a table that starts the note goes above it", () => {
  const view = viewOf(table, [block(true), block(false)]);
  view.dispatch({ selection: { anchor: 0 } });
  separateFromTable(view);
  assert.deepEqual(shown(view), ["\n\n" + table, 0]);
});

test("text typed before a table right below the properties goes between the two", () => {
  const header = "---\na: 1\n---\n";
  const at = header.length;
  const view = viewOf(header + table, [block(true)], { tableFrom: at });
  view.dispatch({ selection: { anchor: at } });
  separateFromTable(view);
  assert.deepEqual(shown(view), [header + "\n\n" + table, at]);
});

function insertText(view: EditorView, data: string) {
  let isPrevented = false;
  const isHandled = insertBesideTable(
    {
      inputType: "insertText",
      data,
      preventDefault() {
        isPrevented = true;
      },
    } as InputEvent,
    view,
  );
  return [isHandled, isPrevented];
}

// The browser's own insertion, after the line is added under it, leaves the
// caret before the last character (emoji picker, dictation: no keydown).
test("text that needs a line added is inserted by the editor", () => {
  const view = viewOf(table, [block(true)]);
  assert.deepEqual(insertText(view, "中文字"), [true, true]);
  const typed = table + "\n\n中文字";
  assert.deepEqual(shown(view), [typed, typed.length]);

  const prose = viewOf("text", [block(false)]);
  assert.deepEqual(insertText(prose, "a"), [false, false]);
  assert.equal(prose.state.doc.toString(), "text");
});

test("input handlers, such as auto pairing, see that text", () => {
  const pair = EditorView.inputHandler.of((view, from, to, text) => {
    view.dispatch({
      changes: { from, to, insert: text + ")" },
      selection: { anchor: from + 1 },
    });
    return true;
  });
  const view = viewOf(table, [block(true)], { extensions: pair });
  insertText(view, "(");
  assert.deepEqual(shown(view), [table + "\n\n()", table.length + 3]);
});

function paste(view: EditorView, data: Record<string, string>, files = 0) {
  pasteBesideTable(
    {
      clipboardData: {
        getData: (type: string) => data[type] ?? "",
        files: { length: files },
      },
    } as unknown as ClipboardEvent,
    view,
  );
  return view.state.doc.toString();
}

test("a paste that brings nothing adds no line", () => {
  assert.equal(paste(viewOf(table, [block(true)]), {}), table);
  const separated = table + "\n\n";
  assert.equal(
    paste(viewOf(table, [block(true)]), { "text/plain": "a" }),
    separated,
  );
  // A copied image has no text.
  assert.equal(paste(viewOf(table, [block(true)]), {}, 1), separated);
});

test("a key typed on a note that is only a table adds the line to type on", () => {
  const type = (key: string, blocks: ReturnType<typeof block>[]) => {
    const view = viewOf(table, blocks);
    const { contentDOM } = view;
    const drawn = contentDOM.querySelector.bind(contentDOM);
    contentDOM.querySelector = (selector: string) =>
      selector.includes("cm-line")
        ? blocks.some((item) => !item.classList.contains()) || null
        : drawn(selector);
    const event = { key, target: contentDOM } as unknown as KeyboardEvent;
    assert.equal(typeOnTableOnlyNote(event, view), false);
    return view.state.doc.toString();
  };
  assert.equal(type("a", [block(true)]), `${table}\n\n`);
  assert.equal(type("ArrowDown", [block(true)]), table);
  // With a line on the page the text itself brings the break.
  assert.equal(type("a", [block(false), block(true)]), table);
});
