import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { pasteIntoListItem } from "../../../src/plugins/smartLists/paste";
import { renumberOnEdit } from "../../../src/plugins/smartLists/renumber";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";

/** `text` pasted at the end of `line`, as the editor pastes it. */
function paste(line: string, text: string): [string, number] {
  const state = EditorState.create({
    doc: line,
    selection: { anchor: line.length },
    // As in the editor: filters run last first, so pasting is merged first.
    extensions: [markdownLanguageSupport(), renumberOnEdit, pasteIntoListItem],
  });
  const after = state.update({
    changes: { from: line.length, insert: text },
    selection: { anchor: line.length + text.length },
    userEvent: "input.paste",
  }).state;
  return [after.doc.toString(), after.selection.main.head];
}

// Every result below is Obsidian 1.14.4's for the same line and paste.
test("a list item pasted onto an empty one keeps one marker", () => {
  const cases: [string, string, string, number?][] = [
    ["- ", "- pasted item", "- pasted item", 13],
    ["- ", "- one\n- two", "- one\n- two"],
    ["1. ", "- bullet", "1. bullet"],
    ["- ", "1. num", "- num"],
    ["- ", "* star", "- star"],
    ["- ", "  - indented", "- indented", 10],
    ["  - ", "- nested paste", "  - nested paste"],
    ["  - ", "- a\n  - b\n- c", "  - a\n  - b\n- c", 15],
    ["1. ", "3. three\n4. four", "1. three\n2. four", 16],
  ];
  for (const [line, text, expected, caret] of cases) {
    const [result, head] = paste(line, text);
    assert.equal(result, expected, JSON.stringify([line, text]));
    if (caret !== undefined) {
      assert.equal(head, caret, JSON.stringify([line, text]));
    }
  }
});

test("a pasted checkbox takes the place of the line's", () => {
  assert.equal(paste("- ", "- [ ] task")[0], "- [ ] task");
  assert.equal(paste("- [x] ", "- [ ] t")[0], "- [ ] t");
  assert.equal(paste("- [ ] ", "- plain")[0], "- [ ] plain");
});

test("other pastes are left alone", () => {
  assert.equal(paste("> ", "> quoted")[0], "> > quoted");
  assert.equal(paste("- existing", "- pasted")[0], "- existing- pasted");
  assert.equal(paste("", "- plain line")[0], "- plain line");
  assert.equal(paste("- ", "-not a marker")[0], "- -not a marker");
  assert.equal(paste("- ", "text then\n- item")[0], "- text then\n- item");
});

/** `text` pasted over `«…»`, or at `|`, in `doc`. */
function pasteAt(doc: string, text: string): string {
  const from = doc.search(/[«|]/u);
  const to = doc.includes("»") ? doc.indexOf("»") - 1 : from;
  let state = EditorState.create({
    doc: doc.replace(/[«»|]/gu, ""),
    selection: { anchor: from, head: to },
    extensions: [markdownLanguageSupport(), renumberOnEdit, pasteIntoListItem],
  });
  state = state.update({
    ...state.replaceSelection(text),
    userEvent: "input.paste",
  }).state;
  const at = state.selection.main.head;
  return state.sliceDoc(0, at) + "|" + state.sliceDoc(at);
}

// Obsidian 1.16.2 keeps one marker whenever only a marker is before the paste.
test("a list item pasted before or over an item's text keeps one marker", () => {
  assert.equal(pasteAt("- |foo", "- bar "), "- bar |foo");
  assert.equal(pasteAt("- «old»", "- new"), "- new|");
  assert.equal(pasteAt("\t- «旧的» 尾", "* 新"), "\t- 新| 尾");
  assert.equal(pasteAt("- «old\n- other»\n- z", "- new"), "- new|\n- z");
  assert.equal(pasteAt("> - |foo", "- bar "), "> - bar |foo");
  assert.equal(pasteAt("1. |b", "- a\n"), "1. a\n|b");
  assert.equal(pasteAt("- [x] |foo", "- [ ] a "), "- [ ] a |foo");
  assert.equal(pasteAt("- [x] «old»", "- new"), "- [x] new|");
  // More than the marker before the paste: nothing is merged.
  assert.equal(pasteAt("- a«b»", "- new"), "- a- new|");
  assert.equal(pasteAt("«- old»", "- new"), "- new|");
  // In code the marker is text.
  assert.equal(pasteAt("```\n- |x\n```", "- y"), "```\n- - y|x\n```");
});
