import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { documentTree } from "../../../src/plugins/livePreview/document-tree";
import { inlineDecorations } from "../../../src/plugins/livePreview/inline";
import { headingLines } from "../../../src/plugins/lineNumbers/headings";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { headings } from "../../../src/markdown/metadata/headings";
import { createRenderer } from "../../../src/markdown/html";

/** The heading texts, hidden text and faint text, the caret at `caret`. */
function drawn(doc: string, caret = doc.length) {
  const state = EditorState.create({
    doc,
    selection: { anchor: caret },
    extensions: [documentTree, markdownLanguageSupport()],
  });
  const texts: [string, string][] = [];
  const hidden: string[] = [];
  const faint: string[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      const cls = String(value.spec.class ?? "");
      if (cls.startsWith("md-list-heading")) {
        texts.push([cls, state.sliceDoc(from, to)]);
      } else if (cls === "md-syntax-mark") {
        faint.push(state.sliceDoc(from, to));
      } else if (value.point && !value.spec.widget && from < to) {
        hidden.push(state.sliceDoc(from, to));
      }
    },
  );
  const gutter: string[] = [];
  headingLines(state).between(0, doc.length, (from, _, marker) => {
    if (marker.elementClass.startsWith("md-h")) {
      gutter.push(`${state.doc.lineAt(from).number} ${marker.elementClass}`);
    }
  });
  return { state, texts, hidden, faint, gutter };
}

// Obsidian 1.16.2 draws the text of a task that opens with `#` as a heading,
// in the note only: the outline and links do not list it.
test("a task whose text opens with # is drawn as a heading", () => {
  const doc = [
    "",
    "- [ ] # One",
    "\t- [ ] ### Nested",
    "1. [x] ## 标题",
    "> - [/] ###### Six",
    "- [ ] #tag",
    "- [ ] ####### seven",
    "",
    "end",
  ].join("\n");
  const { state, texts, hidden, gutter } = drawn(doc);
  assert.deepEqual(texts, [
    ["md-list-heading md-h1", "# One"],
    ["md-list-heading md-h3", "### Nested"],
    ["md-list-heading md-h2", "## 标题"],
    ["md-list-heading md-h6", "###### Six"],
  ]);
  assert.deepEqual(
    hidden.filter((text) => text.startsWith("#")),
    ["# ", "### ", "## ", "###### "],
  );
  assert.deepEqual(gutter, [
    "2 md-h1-gutter",
    "3 md-h3-gutter",
    "4 md-h2-gutter",
    "5 md-h6-gutter is-unpadded",
  ]);
  assert.deepEqual(headings(state.doc), []);
});

test("the caret's line shows the task heading's # faint", () => {
  const { hidden, faint } = drawn("- [ ] # One", 9);
  assert.deepEqual(faint, ["#"]);
  assert.ok(!hidden.includes("# "));
  // A bare `#` stays in view, as an empty heading's does.
  assert.deepEqual(drawn("- [ ] # \n\nend").faint, ["#"]);
});

test("rendered blocks draw a task's heading text the same way", () => {
  const html = createRenderer().renderMarkdown(
    "> [!note]\n> - [ ] ## Two **b**\n> - [ ] #tag",
    { sanitize: (value) => value },
  );
  assert.match(html, /<span class="task-label md-h2">Two <strong>b<\/strong>/);
  assert.match(html, /<span class="task-label">/);
  assert.doesNotMatch(html, /<h2|## /);
});

test("in rendered blocks only a task heading's first line is one", () => {
  const render = (text: string) =>
    createRenderer().renderMarkdown(text, { sanitize: (value) => value });
  for (const lines of ["# T\nmore **b**", "# T  \nmore **b**"]) {
    assert.match(
      render(`- [ ] ${lines}`),
      /<span class="task-label md-h1">T<\/span><br>\s*<span class="task-label">more <strong>b<\/strong><\/span>/,
    );
  }
  // A break inside formatting cannot end the span without crossing its tags.
  assert.match(
    render("- [ ] # **T\nU**"),
    /<span class="task-label md-h1"><strong>T<br>\s*U<\/strong><\/span>/,
  );
});
