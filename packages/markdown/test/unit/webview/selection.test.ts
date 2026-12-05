import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const base = readFileSync(
  path.join(root, "src/webview/styles/base.css"),
  "utf8",
)
  .replace(/\s+/g, " ")
  .replace(/\( /g, "(")
  .replace(/,? \)/g, ")");

test("the selection layer is drawn above line backgrounds and blended, not dimming text", () => {
  const layer =
    /#app \.cm-editor :is\(\.cm-selectionLayer, \.mw-selection-layer\) \{([^}]*)\}/.exec(
      base,
    );
  assert.ok(layer, "selection layer rule");
  assert.match(layer[1] ?? "", /z-index: 1 !important/);
  assert.match(layer[1] ?? "", /mix-blend-mode: var\(--selection-blend\)/);
  // Screen on dark themes, multiply on light ones, whatever the colour:
  // either only lightens (darkens) a painted background, so the selection
  // never vanishes over one, as lighten (darken) could.
  assert.doesNotMatch(base, /--selection-blend: (?:lighten|darken)/);
  assert.match(base, /:root \{[^}]*--selection-blend: screen;/);
  assert.match(
    base,
    /body\.vscode-light, body\.vscode-high-contrast-light \{[^}]*--selection-blend: multiply;/,
  );
  assert.match(
    base,
    /#app \.cm-editor :is\(\.cm-selectionLayer, \.mw-selection-layer\):empty \{\s*display: none;\s*\}/,
  );
});

test("the selection is VS Code's selection colour, with a see-through accent tint as fallback", () => {
  assert.match(
    base,
    /body\.vscode-dark, body\.vscode-light \{ --selection-tint: var\(--vscode-editor-selectionBackground, var\(--selection-accent-tint\)\); --selection-tint-inactive: var\(--vscode-editor-inactiveSelectionBackground, var\(--selection-accent-inactive\)\);/,
  );
  assert.match(
    base,
    /--selection-accent-tint: color-mix\(in oklch, var\(--selection-accent\) 33%, transparent\)/,
  );
  assert.match(
    base,
    /--selection-accent-tint: color-mix\(in oklch, var\(--selection-accent\) 20%, transparent\)/,
  );
  assert.match(
    base,
    /\.cm-focused \.cm-selectionBackground,[^{]*\{\s*background: var\(--selection-tint\);/,
  );
  assert.doesNotMatch(base, /selectionBackground[^{]*\{\s*[^}]*opacity/);
  // A Mermaid label's lines overlap: it keeps the opaque accent mix, never
  // a theme's colour, which may be see-through and double where they meet.
  assert.doesNotMatch(
    base,
    /--selection-solid: var\(--vscode-editor-selectionBackground/,
  );
  assert.match(base, /--selection-solid: var\(--selection-accent-solid\)/);
});

test("the drawn selection has square corners, as in Obsidian", () => {
  assert.doesNotMatch(base, /mw-selection-square/);
  const rules = [
    ...base.matchAll(/([^{}]*selectionBackground[^{}]*)\{([^}]*)\}/g),
  ];
  assert.ok(rules.length > 0, "selection background rules");
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(body ?? "", /radius/, selector);
  }
});

test("a focused field in the note takes the selection tint over CodeMirror's Highlight", () => {
  // drawSelection gives what is focused inside the content (a Properties
  // field, the inline title, a cell's editor) `Highlight !important`.
  assert.match(
    base,
    /#app \.cm-content :focus::selection, #app \.cm-content :focus ::selection \{ background-color: var\(--selection-tint\) !important;/,
  );
});

test("the footnote popover, on the body outside #app, tints its own selection", () => {
  const css = readFileSync(
    path.join(root, "src/plugins/footnotes/footnotes.css"),
    "utf8",
  ).replace(/\s+/g, " ");
  assert.match(
    css,
    /\.mw-footnote-popover ::selection \{ background: var\(--selection-tint\);/,
  );
});

test("Copy and Edit block actions share one row (top and typography)", () => {
  const markdown = readFileSync(
    path.join(root, "src/webview/styles/markdown.css"),
    "utf8",
  ).replace(/\s+/g, " ");
  const code = readFileSync(
    path.join(root, "src/plugins/codeBlocks/codeBlocks.css"),
    "utf8",
  ).replace(/\s+/g, " ");
  const edit = /\.edit-block \{([^}]*)\}/.exec(markdown);
  const copy = /\.copy-code \{([^}]*)\}/.exec(code);
  assert.ok(edit, "edit-block rule");
  assert.ok(copy, "copy-code rule");
  assert.match(edit[1] ?? "", /top: 10px/);
  assert.match(copy[1] ?? "", /top: 10px/);
  assert.match(edit[1] ?? "", /font-size: 0\.6875em/);
  assert.match(copy[1] ?? "", /font-size: 0\.6875em/);
  assert.match(edit[1] ?? "", /line-height: 1\.6/);
  assert.match(copy[1] ?? "", /line-height: 1\.6/);
  assert.match(edit[1] ?? "", /right: 8px/);
  assert.match(copy[1] ?? "", /right: 56px/);
});

test("Mermaid SVG labels opt into text selection", () => {
  const css = readFileSync(
    path.join(root, "src/plugins/diagrams/diagrams.css"),
    "utf8",
  );
  assert.match(css, /user-select:\s*text/);
  assert.match(css, /pre\[data-fence="mermaid"\] svg text/);
});
