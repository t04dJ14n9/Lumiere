import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = new URL("../../../src/", import.meta.url);

/** The declarations of the rule whose selector list ends with `selector`. */
function rule(file: string, selector: string): string {
  const css = readFileSync(new URL(file, src), "utf8");
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `${selector} is styled`);
  return css.slice(start, css.indexOf("}", start));
}

test("selected rows are outlined in high contrast, where VS Code leaves their backgrounds unset", () => {
  const rows = [
    rule("webview/ui/menu.css", ".editor-menu button:focus"),
    rule("plugins/suggest/suggest.css", "> ul > li[aria-selected]"),
    rule(
      "plugins/properties/properties.css",
      '.property-name-suggestions [aria-selected="true"]',
    ),
  ];
  for (const row of rows) {
    // Unset outside high contrast, so the outline shows nothing there.
    assert.match(
      row,
      /outline:\s*1px solid\s+var\(\s*--vscode-[\w-]*(selectionBorder|contrastActiveBorder)/,
    );
    assert.match(row, /--vscode-contrastActiveBorder,\s*transparent/);
    assert.match(row, /outline-offset:\s*-1px/);
  }
});
