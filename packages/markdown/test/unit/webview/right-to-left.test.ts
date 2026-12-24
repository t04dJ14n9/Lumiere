import test from "node:test";
import assert from "node:assert/strict";
import { ensureSyntaxTree } from "@codemirror/language";
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { codeBlockLines } from "../../../src/plugins/editor/right-to-left";

const markdownCss = readFileSync(
  new URL("../../../src/webview/styles/markdown.css", import.meta.url),
  "utf8",
);

/** The declarations of a rule, by its exact selector. */
function rule(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `${selector} is styled`);
  return css.slice(start, css.indexOf("}", start));
}

test("code stays left to right in a right-to-left note", () => {
  for (const selector of [
    "#app .cm-line.md-ltr-line",
    ".markdown-rendered pre",
  ]) {
    assert.match(rule(markdownCss, selector), /direction:\s*ltr/);
    assert.match(rule(markdownCss, selector), /text-align:\s*left/);
  }
  assert.match(
    markdownCss,
    /\n\.markdown-rendered :not\(pre\) > code \{\s*direction:\s*ltr;\s*unicode-bidi:\s*isolate;/,
  );
});

test("code block lines are marked without Live Preview, so in Source mode too", () => {
  const doc =
    "שלום\n\n```js\n(a)->b();\n```\n\n    indented();\n\n> ```\n> quoted();\n> ```\n\ntext";
  const created = EditorState.create({
    doc,
    extensions: [markdownLanguageSupport()],
  });
  // CodeMirror cuts its first parse off after a few milliseconds, which on a
  // busy machine is part of the note: finish it, and take the finished tree.
  ensureSyntaxTree(created, doc.length, 1e9);
  const state = created.update({}).state;
  const marked: number[] = [];
  const view = { state, visibleRanges: [{ from: 0, to: doc.length }] };
  codeBlockLines(view).between(0, doc.length, (from) => {
    marked.push(state.doc.lineAt(from).number);
  });
  assert.deepEqual(marked, [3, 4, 5, 7, 9, 10, 11]);
});

const guidesCss = readFileSync(
  new URL(
    "../../../src/plugins/indentGuides/indentGuides.css",
    import.meta.url,
  ),
  "utf8",
);

test("quote bars and indent guides are drawn from the right in a right-to-left note", () => {
  const quote = rule(
    markdownCss,
    '#app .cm-editor[dir="rtl"] .cm-line.md-quote',
  );
  assert.match(quote, /padding-right:\s*calc\(var\(--quote-depth/);
  assert.match(quote, /to left/);
  assert.match(quote, /background-position:\s*right/);
  assert.match(
    rule(markdownCss, ".markdown-rendered blockquote"),
    /padding-inline-start:[^;]+;\s*border-inline-start:/,
  );
  // Every guide gradient and position follows the side variables.
  assert.doesNotMatch(guidesCss, /gradient\(\s*to right/);
  assert.match(
    guidesCss,
    /\[dir="rtl"\][^{]*\{\s*--guide-to:\s*to left;\s*--guide-side:\s*right;/,
  );
});
