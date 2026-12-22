import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROPERTY_VALUE_MAX_HEIGHT } from "../../markdown/properties/frontmatter-placeholder";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const css = readFileSync(
  path.join(root, "src/plugins/properties/properties.css"),
  "utf8",
).replace(/\s+/g, " ");

test("nested JSON preserves indentation and wraps long values", () => {
  const rule =
    /\.metadata-property-value \.mod-unknown \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(rule, /padding:\s*4px 8px;/);
  assert.match(rule, /box-sizing:\s*border-box;/);
  assert.match(rule, /white-space:\s*pre-wrap;/);
  assert.match(rule, /overflow-wrap:\s*anywhere;/);
});

test("every value that can grow scrolls at the limit the estimates use", () => {
  assert.ok(
    css.includes(
      `--property-value-max-height: ${PROPERTY_VALUE_MAX_HEIGHT}px;`,
    ),
  );
  for (const [selector, scrolls] of [
    [".metadata-property-value .mod-unknown", true],
    [".property-list", true],
    [".metadata-input-yaml", true],
    // Three lines until it has focus; its :focus rule scrolls.
    [
      ".metadata-properties .metadata-input-longtext:not(.metadata-input-yaml)",
      false,
    ],
  ] as const) {
    const start = css.indexOf(` ${selector} {`);
    const rule = css.slice(start, css.indexOf("}", start));
    assert.match(
      rule,
      /max-height: (?:calc\()?var\(--property-value-max-height\)/,
      selector,
    );
    if (scrolls) {
      assert.match(rule, /overflow(?:-y)?: auto;/, selector);
    }
  }
});
