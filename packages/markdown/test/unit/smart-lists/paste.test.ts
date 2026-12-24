import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import {
  pasteIntoListItem,
  pasteIntoQuote,
} from "../../../src/plugins/smartLists/paste";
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
    extensions: [
      markdownLanguageSupport(),
      renumberOnEdit,
      pasteIntoQuote,
      pasteIntoListItem,
    ],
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

// Obsidian 1.16.2: a paste of several lines stays in the quote it lands in.
test("lines pasted into a quote or callout get its markers", () => {
  const cases: [string, string, string][] = [
    ["> quote |", "one\ntwo", "> quote one\n> two|"],
    ["> [!note]\n> |", "一\n\n二", "> [!note]\n> 一\n>\n> 二|"],
    ["> > |", "a\nb", "> > a\n> > b|"],
    [">>|", "a\nb", ">>a\n>> b|"],
    ["- item\n\n  > |", "a\nb", "- item\n\n  > a\n  > b|"],
    // The rest of the line stays quoted after a trailing line break.
    ["> a|b", "x\n", "> ax\n> |b"],
    ["> a| b", "x\n", "> ax\n>| b"],
    ["> «old\n> more» end", "a\nb", "> a\n> b| end"],
    // Pasted text that is quoted itself nests under the caret's quote.
    ["> |", "> a\n> b", "> > a\n> > b|"],
    ["> - |", "- a\n- b", "> - a\n> - b|"],
    ["> 1. |", "a\n5. b", "> 1. a\n> 2. b|"],
    ["> ```\n> |\n> ```", "a\nb", "> ```\n> a\n> b|\n> ```"],
  ];
  for (const [doc, text, expected] of cases) {
    assert.equal(pasteAt(doc, text), expected, JSON.stringify([doc, text]));
  }
});

test("a paste that is not inside a quote's lines is left as it is", () => {
  const cases: [string, string, string][] = [
    // The text already carries the markers for its later lines.
    ["> |", "a\n> b", "> a\n> b|"],
    // Before the marker, and text that only looks like a quote.
    ["|> q", "a\nb", "a\nb|> q"],
    ["```\n> |\n```", "a\nb", "```\n> a\nb|\n```"],
    ["a > |", "b\nc", "a > b\nc|"],
    // The selection runs out of the quote.
    ["> «a\nplain» end", "x\ny", "> x\ny| end"],
    // A trailing line break over whole lines adds nothing.
    ["> «a\n»> b", "x\n", "> x\n|> b"],
  ];
  for (const [doc, text, expected] of cases) {
    assert.equal(pasteAt(doc, text), expected, JSON.stringify([doc, text]));
  }
});

test("each of several pastes gets the markers of its own quote", () => {
  const state = EditorState.create({
    doc: "> \n\n> > ",
    selection: EditorSelection.create([
      EditorSelection.cursor(2),
      EditorSelection.cursor(8),
    ]),
    extensions: [
      markdownLanguageSupport(),
      EditorState.allowMultipleSelections.of(true),
      pasteIntoQuote,
    ],
  });
  const after = state.update({
    ...state.replaceSelection("a\nb"),
    userEvent: "input.paste",
  }).state;
  assert.equal(after.doc.toString(), "> a\n> b\n\n> > a\n> > b");
});

test("which pasted lines get a space, and which selections stay in the quote", () => {
  const cases: [string, string, string][] = [
    ["> |", "a\n  b\n \nc", "> a\n>   b\n>  \n> c|"],
    ["> |", "a\n\n\n", "> a\n>\n>\n> |"],
    // Whole lines of the quote selected, the last one's break left out or in.
    ["> «a\n> b» c", "x\ny", "> x\n> y| c"],
    ["> «a\n»> b", "x\ny", "> x\n> y|> b"],
    // The pasted first line is quoted too: it all nests.
    ["> |", "> a\nb", "> > a\n> b|"],
  ];
  for (const [doc, text, expected] of cases) {
    assert.equal(pasteAt(doc, text), expected, JSON.stringify([doc, text]));
  }
});

test("the quote's depth decides, however its markers are written", () => {
  const cases: [string, string, string][] = [
    ["> > a|", "b\nc", "> > ab\n> > c|"],
    // A quote opened on a list item's line: no new item for each line.
    ["- > |", "a\nb", "- > a\n  > b|"],
    // The same depth written another way, and a deeper line.
    ["> > «a\n>> b» c", "x\ny", "> > x\n> > y| c"],
    ["> «a\n> > b» c", "x\ny", "> x\ny| c"],
    // The rest of the line has a marker already: only the other is added.
    ["> > a|> b", "x\n", "> > ax\n> |> b"],
    // Other blocks inside a quote.
    ["> $$\n> |\n> $$", "a\nb", "> $$\n> a\n> b|\n> $$"],
    ["> h\n> -\n> c«»", "a\nb", "> h\n> -\n> ca\n> b|"],
    ["> %%\n> |\n> %%", "a\nb", "> %%\n> a\n> b|\n> %%"],
  ];
  for (const [doc, text, expected] of cases) {
    assert.equal(pasteAt(doc, text), expected, JSON.stringify([doc, text]));
  }
});
