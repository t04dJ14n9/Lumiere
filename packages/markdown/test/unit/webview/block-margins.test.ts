import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../../../src/webview/styles/markdown.css", import.meta.url),
  "utf8",
).replace(/\s+/g, " ");

test("a block widget keeps its content's margins inside the box CodeMirror measures", () => {
  // Collapsed through the wrapper, an embed's margins were missing from the
  // height map, so every line below it sat lower than CodeMirror believed.
  assert.match(css, /\.hybrid-block \{[^}]*display: flow-root;/);
});
