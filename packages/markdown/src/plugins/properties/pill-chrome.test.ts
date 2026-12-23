import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const css = readFileSync(
  path.join(root, "src/plugins/properties/properties.css"),
  "utf8",
).replace(/\s+/g, " ");

test("pill labels use the full 1.5em inside the border", () => {
  const rule =
    /\.property-list \.multi-select-pill \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(rule, /border:\s*1px solid/);
  assert.match(rule, /border-radius:\s*2em;/);
  assert.match(rule, /padding:\s*0;/);
  assert.match(rule, /background:\s*transparent;/);
  assert.match(rule, /line-height:\s*1\.5;/);
});

test("only tags are padded pills; other lists are plain values, as in Obsidian", () => {
  // Obsidian zeroes --pill-padding-x in a property value, except for tags.
  const content =
    /\.property-list \.multi-select-pill-content \{([^}]*)\}/.exec(css)?.[1] ??
    "";
  assert.ok(content);
  assert.doesNotMatch(content, /margin|padding/);
  assert.match(
    css,
    /\.property-list\.is-tags \.multi-select-pill-content \{ margin-inline-start: 0\.65em;/,
  );
  assert.match(
    css,
    /\.property-list\.is-tags \.multi-select-pill > :last-child \{ margin-inline-end: 0\.65em;/,
  );
  const tags =
    /\.property-list\.is-tags \.multi-select-pill \{([^}]*)\}/.exec(css)?.[1] ??
    "";
  assert.match(tags, /background:\s*var\(--tag-background\);/);
  assert.match(tags, /[^-]color:\s*var\(--tag-color\);/);
});

test("pill focus-visible uses Obsidian inset focus ring via ::after", () => {
  const after =
    /\.property-list \.multi-select-pill:focus-visible::after \{([^}]*)\}/.exec(
      css,
    )?.[1] ?? "";
  assert.match(after, /inset:\s*-2px;/);
  assert.match(after, /box-shadow:/);
});
