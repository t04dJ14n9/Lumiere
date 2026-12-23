import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { PropertyEditing } from "./editing";

/** The note's text after a paste carrying copied properties. */
function paste(doc: string, payload: string, readOnly = false) {
  let state = EditorState.create({
    doc,
    extensions: EditorState.readOnly.of(readOnly),
  });
  const view = {
    get state() {
      return state;
    },
    dom: { querySelectorAll: () => [] },
    dispatch: (spec: TransactionSpec) => {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  const refused: string[] = [];
  const editing = new PropertyEditing({
    view: () => view,
    refuseOnInvalidYaml: (command: string) => refused.push(command),
  } as unknown as ConstructorParameters<typeof PropertyEditing>[0]);
  const handled = editing.pasteProperties(payload);
  return { handled, text: state.doc.toString(), refused };
}

test("pasting copied properties into the text adds them to the note's properties", () => {
  const payload = JSON.stringify({ status: "open", tags: ["甲", "b"] });
  assert.deepEqual(paste("---\ntitle: A\ntags: [b]\n---\nbody", payload), {
    handled: true,
    text: "---\ntitle: A\ntags:\n  - b\n  - 甲\nstatus: open\n---\nbody",
    refused: [],
  });
});

test("a note without properties gets them from a paste", () => {
  const payload = JSON.stringify({ status: "open" });
  for (const [doc, text] of [
    ["body", "---\nstatus: open\n---\nbody"],
    ["", "---\nstatus: open\n---\n"],
    ["> quote", "---\nstatus: open\n---\n> quote"],
    ["\uFEFFbody", "\uFEFF---\nstatus: open\n---\nbody"],
  ] as const) {
    assert.equal(paste(doc, payload).text, text, JSON.stringify(doc));
  }
});

test("a property paste never writes over invalid YAML, and says so", () => {
  const doc = "---\ntitle: [unclosed\n---\nbody";
  assert.deepEqual(paste(doc, '{"status":"open"}'), {
    handled: true,
    text: doc,
    refused: ["addProperty"],
  });
});

test("other pastes are left to the text", () => {
  for (const [doc, payload, readOnly] of [
    ["body", "", false],
    ["body", '{"status":"open"}', true],
    // An unclosed `---` may be a header still being typed.
    ["---\nbody", '{"status":"open"}', false],
  ] as const) {
    assert.equal(paste(doc, payload, readOnly).handled, false, doc + payload);
  }
  // A damaged payload is dropped, not typed into the note.
  assert.deepEqual(paste("body", "{").text, "body");
  assert.equal(paste("body", "{").handled, true);
});
