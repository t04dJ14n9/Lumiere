import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../../../src/${path}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");
const markdownCss = read("webview/styles/markdown.css");

/** The declarations of the rule with exactly this selector (on one line). */
function rule(css: string, selector: string): string {
  const found = css
    .split("}")
    .map((part) => part.split("{"))
    .find(([head]) => head!.trim() === selector);
  assert.ok(found, `${selector} is styled`);
  return found[1]!;
}

test("a heading one empty line after a heading gets no space above", () => {
  const follower = rule(
    markdownCss,
    "#app .cm-line.md-heading:not(.md-quote) + .cm-line:has(> br:only-child) + .cm-line.md-heading",
  );
  assert.match(follower, /padding-top:\s*0;/);
});

test("a tag is a size smaller than its text, except in a heading line", () => {
  const tags = read("plugins/tags/tags.css");
  const tag = rule(tags, ".md-tag");
  assert.match(tag, /font: inherit;.*font-size: 0\.875em;/);
  assert.match(tag, /padding: 0\.25em 0\.65em;/);
  assert.match(
    rule(tags, "#app .md-heading .md-tag, #app .md-list-heading .md-tag"),
    /font-size: inherit;/,
  );
});

test("code blocks have Obsidian 1.16's side padding and corners", () => {
  assert.match(
    rule(markdownCss, "#app .cm-line.md-code-line"),
    /padding-inline: 20px;/,
  );
  assert.match(
    rule(markdownCss, "#app .cm-line.md-code-fence-open"),
    /border-radius: 8px 8px 0 0;/,
  );
  assert.match(
    rule(markdownCss, "#app .cm-line.md-code-fence-close"),
    /border-radius: 0 0 8px 8px;/,
  );
  const pre = rule(markdownCss, ".markdown-rendered pre");
  assert.match(pre, /padding: 16px 20px;/);
  assert.match(pre, /border-radius: 8px;/);
});

test("a heading inside a quote has no space above", () => {
  assert.match(
    rule(markdownCss, "#app .cm-line.md-quote.md-heading"),
    /padding-top: 0;/,
  );
});

test("a horizontal rule is 2px thick, in Live Preview and rendered", () => {
  assert.match(
    rule(markdownCss, "#app .cm-line.md-hr-line:not(.is-revealed)"),
    /center \/ 100% 2px no-repeat;/,
  );
  assert.match(
    rule(markdownCss, ".markdown-rendered hr"),
    /border-top: 2px solid/,
  );
});

test("rendered blocks space paragraphs, lists and headings as Obsidian does", () => {
  assert.match(
    rule(markdownCss, ".markdown-rendered p"),
    /margin: var\(--text-size\) 0;/,
  );
  assert.match(
    rule(markdownCss, ".markdown-rendered :where(ul, ol)"),
    /margin: 0; padding-inline: var\(--list-indent\) 0;/,
  );
  const outermost = rule(
    markdownCss,
    ".markdown-rendered :where(ul, ol):not(:where(li *))",
  );
  assert.match(outermost, /margin-block: var\(--text-size\);/);
  assert.match(outermost, /padding-inline-start: 3ch;/);
  assert.match(
    rule(markdownCss, ".markdown-rendered li"),
    /padding-block: 0\.075em;/,
  );
  assert.match(
    rule(
      markdownCss,
      ".markdown-rendered :is(h1, h2, h3, h4, h5, h6):where(p + *, pre + *, table + *, ul + *, ol + *)",
    ),
    /margin-top: calc\(2\.5 \* var\(--text-size\)\);/,
  );
});

test("a query's result list keeps its own indent", () => {
  const item = rule(
    read("plugins/search/search.css"),
    ".embedded-search ul > li.search-result-file-title",
  );
  assert.match(item, /margin-inline-start: 0;/);
  assert.match(item, /padding-block: 0;/);
});

test("a list item's heading keeps its marker whole and its code heading-sized", () => {
  assert.match(
    rule(
      markdownCss,
      "#app .cm-line.md-heading .md-syntax-mark, #app .cm-line.md-heading .md-header-space, #app .md-list-heading .md-syntax-mark, #app .md-list-heading .md-header-space",
    ),
    /white-space: pre;/,
  );
  assert.match(
    rule(
      markdownCss,
      "#app .cm-line.md-heading:not(.md-quote) .md-inline-code, #app .md-list-heading .md-inline-code",
    ),
    /font-size: inherit;/,
  );
});
