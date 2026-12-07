import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { withSheetWindow } from "../../../test/support/sheet-window";
import { TaskBox } from "./widget";
import { taskEdit, taskEditInDoc, checklistEdit, runChecklist } from "./edits";
test("checkbox changes check the expected line and preserve quotes, labels and custom states", () => {
  const text = "> 1. [?] 🧠 task\n- [ ] second";
  const edit = taskEdit(text, 0, "> 1. [?] 🧠 task", true)!;
  assert.equal(
    EditorState.create({ doc: text })
      .update({ changes: edit })
      .newDoc.toString(),
    "> 1. [x] 🧠 task\n- [ ] second",
  );
  assert.equal(taskEdit(text, 0, "> 1. [ ] stale", true), undefined);
  assert.equal(taskEdit(text, 2, "missing", true), undefined);
  assert.equal(taskEdit("plain", 0, "plain", true), undefined);
});
test("a checkbox click edits one line of the document without reading the rest", () => {
  const text =
    "# 🧠 title\n> 1. [?] 🧠 task\n\n- [ ] second\n  - [x] nested\nplain";
  const doc = Text.of(text.split("\n"));
  const wholeNote = () => {
    throw new Error("read the whole document");
  };
  doc.toString = wholeNote;
  doc.sliceString = wholeNote;
  for (const [line, expected, checked] of [
    [1, "> 1. [?] 🧠 task", true],
    [3, "- [ ] second", true],
    [4, "- [x] nested", false],
    [4, "- [x] stale", false],
    [4, "  - [x] nested", false],
    [5, "plain", true],
    [6, "past the end", true],
    [-1, "before", true],
    [1.5, "fraction", true],
  ] as const) {
    assert.deepEqual(
      taskEditInDoc(doc, line, expected, checked),
      taskEdit(text, line, expected, checked),
      `${line} ${expected}`,
    );
  }
  assert.equal(taskEditInDoc(doc, 3, "- [ ] second", true)?.from, 32);
});
test("checklist cycling preserves list identity and includes a final column-zero line, as Obsidian 1.15 does", () => {
  let state = EditorState.create({
    doc: "- item\nnext",
    selection: { anchor: 0, head: 7 },
  });
  state = state.update(checklistEdit(state, true)).state;
  assert.equal(state.doc.toString(), "- item\n- next");
  state = state.update(checklistEdit(state, true)).state;
  assert.equal(state.doc.toString(), "- [ ] item\n- [ ] next");
  state = state.update(checklistEdit(state, true)).state;
  assert.equal(state.doc.toString(), "- [x] item\n- [x] next");
  state = state.update(checklistEdit(state, true)).state;
  assert.equal(state.doc.toString(), "- item\n- next");
});

test("cycling a completed task without trailing text preserves the next line", () => {
  const state = EditorState.create({ doc: "- [x]\nnext" });
  assert.equal(
    state.update(checklistEdit(state, true)).newDoc.toString(),
    "- \nnext",
  );
});

test("toggling the checkbox status works as Obsidian's Cmd+L", () => {
  const toggle = (doc: string) => {
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
    });
    return state.update(checklistEdit(state, false)).newDoc.toString();
  };
  assert.equal(toggle("a"), "- [ ] a");
  assert.equal(toggle(""), "- [ ] ");
  assert.equal(toggle("- a"), "- [ ] a");
  assert.equal(toggle("1. a"), "1. [ ] a");
  assert.equal(toggle("- [ ] a"), "- [x] a");
  assert.equal(toggle("- [x] a"), "- [ ] a");
  assert.equal(toggle("> a"), "> - [ ] a");
  assert.equal(toggle("> - [ ] a"), "> - [x] a");
  assert.equal(toggle("\ta"), "\t- [ ] a");
  assert.equal(toggle("# a"), "- [ ] # a");
});

test("toggling on an empty line leaves the caret after the new box", () => {
  const state = EditorState.create({ doc: "" });
  const next = state.update(checklistEdit(state, false)).state;
  assert.equal(next.doc.toString(), "- [ ] ");
  assert.equal(next.selection.main.head, 6);
});

test("the checklist commands also refuse a caret at a table's end and a secondary caret in a row", () => {
  const table = "| a | b |\n| --- | --- |\n| c | d |";
  const doc = `${table}\n\nafter`;
  const initials = [
    EditorState.create({ doc, selection: { anchor: table.length } }),
    EditorState.create({
      doc,
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(doc.indexOf("c")),
          EditorSelection.cursor(doc.indexOf("after")),
        ],
        1,
      ),
      extensions: [EditorState.allowMultipleSelections.of(true)],
    }),
  ];
  for (const cycle of [false, true]) {
    for (const initial of initials) {
      let state = initial;
      let dispatched = false;
      const view = {
        get state() {
          return state;
        },
        dispatch(spec: Parameters<EditorState["update"]>[0]) {
          dispatched = true;
          state = state.update(spec).state;
        },
      } as unknown as EditorView;
      assert.equal(runChecklist(view, cycle), false);
      assert.equal(dispatched, false);
      assert.equal(state.doc.toString(), doc);
    }
  }
});

test("the checklist commands refuse a selection that spans a table", () => {
  const table = "| a | b |\n| --- | --- |\n| c | d |";
  const doc = `before\n\n${table}\n\nafter`;
  for (const cycle of [false, true]) {
    let state = EditorState.create({
      doc,
      selection: { anchor: 0, head: doc.length },
    });
    let dispatched = false;
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: Parameters<EditorState["update"]>[0]) {
        dispatched = true;
        state = state.update(spec).state;
      },
    } as unknown as EditorView;
    assert.equal(runChecklist(view, cycle), false);
    assert.equal(dispatched, false);
    assert.equal(state.doc.toString(), doc);
  }
});

// Obsidian 1.15.0 registers both checklist commands behind
// `if (!a.inTableCell)` (issue #693).
test("the checklist commands are refused inside a table cell and run outside one", () => {
  const table = "| a | b |\n| --- | --- |\n| c | d |";
  const viewAt = (doc: string, anchor: number) => {
    let state = EditorState.create({ doc, selection: { anchor } });
    let dispatched = false;
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: Parameters<EditorState["update"]>[0]) {
        dispatched = true;
        state = state.update(spec).state;
      },
    } as unknown as EditorView;
    return { view, didDispatch: () => dispatched };
  };
  for (const cycle of [false, true]) {
    const refused = viewAt(table, table.indexOf("c"));
    assert.equal(runChecklist(refused.view, cycle), false);
    assert.equal(refused.didDispatch(), false);
    assert.equal(refused.view.state.doc.toString(), table);

    const allowed = viewAt("item", 2);
    assert.equal(runChecklist(allowed.view, cycle), true);
    assert.equal(allowed.didDispatch(), true);
  }
});

test("a stale checkbox click is refused before the lines above it are summed", (t) => {
  const text = Array.from({ length: 2000 }, (_, n) => `- [ ] task ${n}`).join(
    "\n",
  );
  // Summing the lengths of the lines above is the one reduce on this path.
  const reduce = Array.prototype.reduce;
  const summed = { calls: 0 };
  Array.prototype.reduce = function (this: unknown[], ...args: unknown[]) {
    summed.calls++;
    return (reduce as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof Array.prototype.reduce;
  t.after(() => {
    Array.prototype.reduce = reduce;
  });
  assert.equal(taskEdit(text, 1500, "- [ ] edited since", true), undefined);
  assert.equal(taskEdit(text, 5000, "- [ ] past the end", true), undefined);
  assert.equal(summed.calls, 0);
  assert.deepEqual(taskEdit(text, 1500, "- [ ] task 1500", true)?.insert, "x");
  assert.equal(summed.calls, 1);
});

test("clicking a task box edits its line through the document, not a copy of the note", () => {
  withSheetWindow((window) => {
    const doc = Text.of(["- [ ] first", "- [ ] second"]);
    const wholeNote = () => {
      throw new Error("read the whole document");
    };
    doc.toString = wholeNote;
    const dispatched: unknown[] = [];
    const view = {
      state: { doc },
      posAtDOM: () => doc.line(2).from,
      dispatch: (spec: unknown) => dispatched.push(spec),
    } as unknown as EditorView;
    const box = new TaskBox("- [ ] second", false).toDOM(view);
    box.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    assert.deepEqual(dispatched, [
      { changes: { from: 15, to: 16, insert: "x" }, userEvent: "input.task" },
    ]);
  });
});
