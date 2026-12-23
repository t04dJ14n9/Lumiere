import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { PropertyEditing, isNestedPropertyValue } from "./editing";
import { frontmatter } from "../../markdown/properties";
import { itemOccurrence } from "./chips";
import { protocol } from "./protocol";

test("property edits reject stale headers and combine displayed ordering with one source transaction", () => {
  let state = EditorState.create({ doc: "---\na: 1\nb: two\n---\nBody" });
  let transactions = 0;
  const view = {
    get state() {
      return state;
    },
    dom: {
      querySelectorAll: () => [
        { dataset: { propertyRow: "b" } },
        { dataset: { propertyRow: "a" } },
      ],
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
      transactions++;
    },
  } as unknown as EditorView;
  const editing = new PropertyEditing({
    view: () => view,
    refuseOnInvalidYaml: () => {},
    action: () => {},
    refresh: () => {},
    sheetChanged: () => {},
    setType: () => {},
    show: () => {},
    focusTitle: () => {},
    pageHeading: () => {},
    signal: new AbortController().signal,
  });
  assert.equal(
    editing.edit("stale", { type: "set", key: "a", value: 2 }),
    false,
  );
  assert.equal(transactions, 0);
  assert.equal(
    editing.edit(frontmatter(state.doc.toString())!.raw, {
      type: "set",
      key: "a",
      value: 2,
    }),
    true,
  );
  assert.equal(transactions, 1);
  assert.deepEqual(Object.keys(frontmatter(state.doc.toString())!.values!), [
    "b",
    "a",
  ]);
  assert.equal(frontmatter(state.doc.toString())!.values!.a, 2);
  assert.ok(state.doc.toString().endsWith("Body"));
});

test("clearing the file properties keeps a byte order mark before the fence", () => {
  let state = EditorState.create({ doc: "\uFEFF---\na: 1\n---\nBody" });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  const editing = new PropertyEditing({
    view: () => view,
    refuseOnInvalidYaml: () => {},
    action: () => {},
    refresh: () => {},
    sheetChanged: () => {},
    setType: () => {},
    show: () => {},
    focusTitle: () => {},
    pageHeading: () => {},
    signal: new AbortController().signal,
  });
  assert.equal(editing.clear(), true);
  assert.equal(state.doc.toString(), "\uFEFFBody");
});

test("clearing the file properties does not turn a body's --- block into the properties", () => {
  const body = "---\nx: 2\n---\nBody";
  let state = EditorState.create({ doc: `---\na: 1\n---\n${body}` });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  const editing = new PropertyEditing({
    view: () => view,
    refuseOnInvalidYaml: () => {},
    action: () => {},
    refresh: () => {},
    sheetChanged: () => {},
    setType: () => {},
    show: () => {},
    focusTitle: () => {},
    pageHeading: () => {},
    signal: new AbortController().signal,
  });
  assert.equal(editing.clear(), true);
  assert.equal(state.doc.toString(), `\n${body}`);
  assert.equal(frontmatter(state.doc.toString()), undefined);
});

/** An editor that counts what the host's answers make the sheet and the blocks draw again. */
function countingEditing(collapsed?: boolean) {
  const calls = { sheet: 0, blocks: 0, setCollapsed: [] as boolean[] };
  const editing = new PropertyEditing({
    view: () => undefined,
    refuseOnInvalidYaml: () => {},
    action: () => {},
    refresh: () => {
      calls.blocks++;
    },
    sheetChanged: () => {
      calls.sheet++;
    },
    setType: () => {},
    setCollapsed: (next) => {
      calls.setCollapsed.push(next);
    },
    ...(collapsed === undefined ? {} : { collapsed }),
    show: () => {},
    focusTitle: () => {},
    pageHeading: () => {},
    signal: new AbortController().signal,
  });
  return { editing, calls };
}

test("a property types answer the editor already holds changes nothing, and a different one only the sheet", () => {
  const { editing, calls } = countingEditing();
  // Every open is answered, even when the vault has no types.
  editing.receiveTypes({ types: {} });
  assert.equal(calls.sheet, 0);
  editing.receiveTypes({ types: { status: "text", due: "date" } });
  assert.equal(calls.sheet, 1);
  // The same registry, in another order, and the echo of this panel's own change.
  editing.receiveTypes({ types: { due: "date", status: "text" } });
  editing.receiveTypes({ types: { status: "text", due: "date" } });
  assert.equal(calls.sheet, 1);
  editing.receiveTypes({ types: { status: "list", due: "date" } });
  editing.receiveTypes({ types: { status: "list" } });
  assert.equal(calls.sheet, 3);
  assert.equal(calls.blocks, 0);
});

test("a collapsed answer the editor already holds changes nothing, and a different one only the sheet", () => {
  const { editing, calls } = countingEditing();
  editing.receiveCollapsed(false);
  assert.equal(calls.sheet, 0);
  editing.receiveCollapsed(true);
  assert.equal(calls.sheet, 1);
  assert.equal(editing.isCollapsed, true);
  editing.receiveCollapsed(true);
  assert.equal(calls.sheet, 1);
  // The host's echo of this panel's own change comes back as the same answer.
  editing.setCollapsed(false);
  assert.equal(calls.sheet, 2);
  assert.deepEqual(calls.setCollapsed, [false]);
  editing.receiveCollapsed(false);
  assert.equal(calls.sheet, 2);
  assert.equal(calls.blocks, 0);
});

test("a sheet that starts collapsed, as the host said when the panel opened, is not changed by the same answer", () => {
  const { editing, calls } = countingEditing(true);
  assert.equal(editing.isCollapsed, true);
  assert.equal(editing.editor("current").collapsed?.(), true);
  editing.receiveCollapsed(true);
  assert.equal(calls.sheet, 0);
  editing.receiveCollapsed(false);
  assert.equal(calls.sheet, 1);
  assert.equal(editing.isCollapsed, false);
});

test("chip editing tracks duplicate occurrences through concurrent list additions and removals", () => {
  assert.equal(itemOccurrence(["a", "b", "a"], ["x", "a", "b", "a"], 2), 3);
  assert.equal(itemOccurrence(["a", "b", "a"], ["a", "b"], 2), -1);
});

test("property RPC rejects arbitrary preference types and oversized keys", () => {
  assert.throws(() =>
    protocol.requests.setType.params.parse({ key: "a", kind: "html" }),
  );
  assert.throws(() =>
    protocol.requests.setType.params.parse({
      key: "a".repeat(256),
      kind: "text",
    }),
  );
  assert.deepEqual(protocol.requests.setType.params.parse({ key: "a" }), {
    key: "a",
  });
});

test("type conversion leaves nested objects in source but permits scalar lists", () => {
  for (const value of [null, "text", 1, false, [], [null, 1, "text", false]]) {
    assert.equal(isNestedPropertyValue(value), false);
  }
  for (const value of [{ child: 1 }, [["nested"]], [{ child: 1 }]]) {
    assert.equal(isNestedPropertyValue(value), true);
  }
});

test("a row switched to its type's control stays so only while its value and type are the same", () => {
  let redraws = 0;
  const editing = new PropertyEditing({
    view: () => undefined,
    refuseOnInvalidYaml: () => {},
    action: () => {},
    refresh: () => {},
    sheetChanged: () => redraws++,
    setType: () => {},
    show: () => {},
    focusTitle: () => {},
    pageHeading: () => {},
    signal: new AbortController().signal,
  });
  const sheet = editing.editor("current");
  assert.equal(sheet.showsAssigned!("due", "next week"), false);
  sheet.showAssigned!("due", "next week");
  assert.equal(redraws, 1);
  assert.equal(sheet.showsAssigned!("due", "next week"), true);
  assert.equal(sheet.showsAssigned!("due", "next month"), false);
  // A value that returns, by undo say, needs a new click.
  assert.equal(sheet.showsAssigned!("due", "next week"), false);
  sheet.showAssigned!("due", "next week");
  sheet.setType!("due", "number");
  assert.equal(sheet.showsAssigned!("due", "next week"), false);
});
