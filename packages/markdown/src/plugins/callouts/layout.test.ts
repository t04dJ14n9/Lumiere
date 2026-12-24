import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const css = readFileSync(
  path.join(root, "src/plugins/callouts/callouts.css"),
  "utf8",
).replace(/\s+/g, " ");

const declarations = (selector: string) =>
  css
    .split("}")
    .map((part) => part.split("{"))
    .find(
      ([head]) => head!.replace(/\/\*.*?\*\//g, "").trim() === selector,
    )?.[1] ?? "";

test("callout box and body are spaced as in Obsidian 1.16", () => {
  const box = declarations(".callout");
  assert.match(box, /padding:\s*16px;/);
  assert.match(box, /border-radius:\s*8px;/);
  assert.match(
    box,
    /border:\s*1px solid rgba\(var\(--callout-color\), 0\.05\);/,
  );
  assert.match(
    declarations(".callout-icon"),
    /width:\s*16px;\s*height:\s*16px;/,
  );
  assert.match(
    declarations(".callout-title + .callout-content"),
    /padding-inline-start:\s*24px;/,
  );
  assert.match(
    declarations(".callout-content > :first-child"),
    /margin-top:\s*8px;/,
  );
  assert.match(
    declarations(".callout-content > :last-child"),
    /margin-bottom:\s*0;/,
  );
});

test("callout title matches Obsidian flex-start and 8px gap", () => {
  const rule = /\.callout-title \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(rule, /align-items:\s*flex-start;/);
  assert.match(rule, /gap:\s*8px;/);
  assert.match(rule, /line-height:\s*1\.3;/);
});

test("callout icon flex-centers against multi-line titles", () => {
  const rule = /\.callout-icon \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(rule, /display:\s*flex;/);
  assert.match(rule, /align-items:\s*center;/);
});

test("Live Preview zeros outer callout margin; nested keep 1em", () => {
  assert.match(css, /\.hybrid-callout \.callout \{[^}]*margin:\s*0;/);
  const nested =
    /\.hybrid-callout \.callout-content \.callout,\s*\.callout-content \.callout \{([^}]*)\}/.exec(
      css,
    )?.[1] ?? "";
  assert.match(nested, /margin:\s*1em 0;/);
});
