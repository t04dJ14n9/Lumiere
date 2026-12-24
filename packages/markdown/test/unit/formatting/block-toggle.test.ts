import test from "node:test";
import assert from "node:assert/strict";
import {
  EditorSelection,
  EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { insertCallout } from "../../../src/plugins/callouts/edit";
import { wikilinkEdit } from "../../../src/markdown/wikilink-edit";
import { fenceLines, linkEdit } from "../../../src/plugins/formatting/lines";
import { mathBlockEdit } from "../../../src/plugins/math/commands";

// Every expected note follows Obsidian 1.16.2 (read in code). "|" is a caret,
// and two of them are a selection.
function run(
  doc: string,
  command: (state: EditorState) => TransactionSpec,
): string {
  const anchor = doc.indexOf("|");
  const last = doc.lastIndexOf("|");
  const head = last === anchor ? anchor : last - 1;
  const state = EditorState.create({
    doc: doc.replace(/\|/gu, ""),
    selection: { anchor, head },
    extensions: [markdownLanguageSupport()],
  });
  return state.update(command(state)).state.doc.toString();
}

const code = (doc: string) =>
  run(doc, (state) => fenceLines(state, "```", "```"));
const math = (doc: string) => run(doc, mathBlockEdit);
const callout = (doc: string) => run(doc, insertCallout);

test("Insert Code Block inside a code block removes its fences", () => {
  assert.equal(code("a\n```js\nlet |x;\n```\nb"), "a\nlet x;\nb");
  assert.equal(code("```j|s\nx\n```"), "x");
  assert.equal(code("x\n~~~\n中文\n~~~|"), "x\n中文");
  assert.equal(code("> ```\n> a|\n> ```"), "> a");
  assert.equal(code("- ```sh\n  ls|\n  ```\n- b"), "- \n  ls\n- b");
  assert.equal(code("```\nopen|"), "open");
  assert.equal(code("```\n|a\nb|\n```"), "a\nb");
  // Outside it, or in a block of the other kind, a block goes in.
  assert.equal(code("```\na\n```\nb|"), "```\na\n```\n```\nb\n```");
  assert.equal(code("$$\nx|\n$$"), "$$\n```\nx\n```\n$$");
});

test("Insert Math Block inside a math block removes its $$", () => {
  assert.equal(math("$$\nx+|y\n$$"), "x+y");
  assert.equal(math("$|$x$$"), "x");
  assert.equal(math("a $$x|$$ b"), "a x b");
  assert.equal(math("> $$\n> x|\n> $$\nz"), "> x\nz");
  assert.equal(math("$$\nx|"), "x");
  assert.equal(math("```\nx|\n```"), "```\n$$\nx\n$$\n```");
  assert.equal(math("a $x|$ b"), "$$\na $x$ b\n$$");
});

test("Insert Callout inside a callout removes it", () => {
  assert.equal(callout("> [!NOTE]\n> te|xt"), "text");
  assert.equal(callout("> [!NOTE] Title\n> some |text"), "Title\n\nsome text");
  assert.equal(
    callout("above\n> [!tip]- 标题\n> a|\n> > b\nbelow"),
    "above\n\n标题\n\na\n> b\nbelow",
  );
  assert.equal(callout("a\n> [!NOTE]\nb|"), "a\n> [!NOTE]\n\n> [!NOTE]\n> b");
  assert.equal(callout("> [!NOTE]|\n> x"), "x");
  assert.equal(callout("> [!NOTE]\n> a|\n---"), "a\n\n---");
  // A whole callout selected nests a new one.
  assert.equal(callout("|> [!NOTE]\n> x|"), "> [!NOTE]\n> > [!NOTE]\n> > x");
  // A plain quote is no callout.
  assert.equal(callout("> a|"), "> [!NOTE]\n> > a");
});

test("several carets leave each block they are in", () => {
  const doc = "```\na\n```\nmid\n```\nb\n```";
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create([
      EditorSelection.cursor(4),
      EditorSelection.cursor(doc.indexOf("b")),
    ]),
    extensions: [
      markdownLanguageSupport(),
      EditorState.allowMultipleSelections.of(true),
    ],
  });
  const next = state.update(fenceLines(state, "```", "```")).state;
  assert.equal(next.doc.toString(), "a\nmid\nb");
});

const carets = (
  doc: string,
  command: (state: EditorState) => TransactionSpec,
) => {
  const parts = doc.split("|");
  let at = 0;
  const ranges = parts
    .slice(0, -1)
    .map((part) => EditorSelection.cursor((at += part.length)));
  const state = EditorState.create({
    doc: parts.join(""),
    selection: EditorSelection.create(ranges),
    extensions: [EditorState.allowMultipleSelections.of(true)],
  });
  const next = state.update(command(state)).state;
  let shown = next.doc.toString();
  for (const { head } of [...next.selection.ranges].reverse()) {
    shown = `${shown.slice(0, head)}|${shown.slice(head)}`;
  }
  return shown;
};

test("the link commands take out the empty link the caret is in", () => {
  const commands = [
    linkEdit,
    (state: EditorState) => wikilinkEdit(state, false),
    (state: EditorState) => wikilinkEdit(state, true),
  ];
  for (const command of commands) {
    assert.equal(carets("a [|]() b", command), "a | b");
    assert.equal(carets("a [](|)", command), "a |");
    assert.equal(carets("> - [[|]]", command), "> - |");
    assert.equal(carets("![[|]]", command), "|");
    assert.equal(carets("[[|]] 中 [|]()", command), "| 中 |");
  }
  // An image's brackets are no link, and one caret elsewhere inserts at both.
  assert.equal(carets("![](|)", linkEdit), "![]([|]())");
  assert.equal(carets("![|]()", linkEdit), "![[|]()]()");
  assert.equal(carets("[[|]] x|", linkEdit), "[[[|]()]] x[|]()");
  assert.equal(carets("[[a|]]", linkEdit), "[[a[|]()]]");
});

test("fence lines go together, leaving no empty line behind", () => {
  assert.equal(code("```|\n```"), "");
  assert.equal(code("a\n```|\n```"), "a");
  assert.equal(math("$$|$$"), "");
  assert.equal(math("a\n> $$\n> $$|\nb"), "a\nb");
  const doc = "$$x$$\n```\n```\n$$\ny\n$$";
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create([
      EditorSelection.cursor(2),
      EditorSelection.cursor(doc.indexOf("y")),
    ]),
    extensions: [
      markdownLanguageSupport(),
      EditorState.allowMultipleSelections.of(true),
    ],
  });
  const next = state.update(mathBlockEdit(state)).state;
  assert.equal(next.doc.toString(), "x\n```\n```\ny");
});

test("Insert Callout keeps the text around a removed callout apart", () => {
  assert.equal(callout("> [!note] Title\n> bo|dy"), "Title\n\nbody");
  assert.equal(callout("> [!note]\n> bo|dy"), "body");
  assert.equal(callout("text\n> [!note]\n> bo|dy"), "text\n\nbody");
  assert.equal(callout("text\n> [!note]\n>\n> bo|dy"), "text\n\nbody");
  assert.equal(callout("a\n> [!note]|\nb"), "a\n\nb");
  assert.equal(callout("a\n> [!note]|"), "a");
  assert.equal(callout("> [!note]|"), "");
  assert.equal(callout("> [!note]\n> bo|dy\n==="), "body\n\n===");
  // Callout markup inside code is only text.
  assert.equal(
    callout("```\n> [!note]|\n```"),
    "```\n\n> [!NOTE]\n> > [!note]\n\n```",
  );
});

test("the link commands leave selected text to be linked", () => {
  assert.equal(run("[[|]]|", linkEdit), "[[[]]]()");
});

test("removing fences or a callout leaves the caret before the same text", () => {
  assert.equal(code("```|\n```\nb"), "b");
  const shown = (doc: string, command: (s: EditorState) => TransactionSpec) => {
    const state = EditorState.create({
      doc: doc.replace("|", ""),
      selection: { anchor: doc.indexOf("|") },
      extensions: [markdownLanguageSupport()],
    });
    const next = state.update(command(state)).state;
    const { head } = next.selection.main;
    return `${next.sliceDoc(0, head)}|${next.sliceDoc(head)}`;
  };
  const fence = (state: EditorState) => fenceLines(state, "```", "```");
  assert.equal(shown("a\n```js\nlet |x;\n```\nb", fence), "a\nlet |x;\nb");
  assert.equal(shown("```\n|x\n```", fence), "|x");
  assert.equal(
    shown("above\n> [!note] Title\n> some |text", insertCallout),
    "above\n\nTitle\n\nsome |text",
  );
  assert.equal(
    shown("above\n> [!note] |Title", insertCallout),
    "above\n\n|Title",
  );
  assert.equal(
    shown("above\n|> [!note] Title", insertCallout),
    "above\n\n|Title",
  );
});
