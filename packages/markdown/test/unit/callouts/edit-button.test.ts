import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("a callout's title leaves room for the Edit button that appears over it", () => {
  const css = readFileSync(
    new URL("../../../src/plugins/callouts/callouts.css", import.meta.url),
    "utf8",
  );
  // Physical: the button is at the right whichever way the note reads.
  assert.match(
    css,
    /\n\.hybrid-callout \.callout-title \{\s*padding-right:\s*44px;/,
  );
});
