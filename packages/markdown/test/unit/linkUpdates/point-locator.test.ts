import test from "node:test";
import assert from "node:assert/strict";
import { pointLocator } from "../../../src/plugins/linkUpdates/yaml-safe-edits";

/** What the rewrite computed before the line table: a copy of the text before each offset. */
function pointAt(text: string, offset: number): { line: number; col: number } {
  const before = text.slice(0, offset);
  const line = before.split("\n").length - 1;
  return { line, col: offset - (before.lastIndexOf("\n") + 1) };
}

test("every offset of a text maps to the line and column it always did", () => {
  const texts = [
    "",
    "one line",
    "a\nb\nc",
    "ends with a break\n",
    "\n\nblank lines first\n\n",
    "windows\r\nbreaks\r\nhere\r\n",
    "---\ntitle: x\n---\n[[Note]] and [[Other|alias]]\n\nlast",
  ];
  for (const text of texts) {
    const locate = pointLocator(text);
    // Past the end too: the old way clamped to the whole text.
    for (let offset = 0; offset <= text.length + 2; offset++) {
      assert.deepEqual(
        locate(offset),
        pointAt(text, offset),
        `${JSON.stringify(text)} at ${offset}`,
      );
    }
  }
});

test("thousands of lookups in a large note do not copy the text each time", () => {
  const text = Array.from(
    { length: 8_000 },
    (_, i) => `- item ${i} links to [[Note ${i}]] and more filler text`,
  ).join("\n");
  const offsets = Array.from({ length: 8_000 }, (_, i) =>
    text.indexOf(`[[Note ${i}]]`),
  );
  const runs = [0, 1, 2].map(() => {
    const start = performance.now();
    const locate = pointLocator(text);
    let lines = 0;
    for (const offset of offsets) {
      lines += locate(offset).line + locate(offset + 5).line;
    }
    assert.ok(lines > 0);
    return performance.now() - start;
  });
  const median = runs.sort((a, b) => a - b)[1]!;
  // Copying the text before each of 16,000 offsets takes seconds.
  assert.ok(median < 100, `16,000 lookups took ${median.toFixed(0)} ms`);
});
