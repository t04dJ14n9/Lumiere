import assert from "node:assert/strict";
import test from "node:test";
import { TableWidget } from "./widget";

test("a position in a table is on its row, so a jump there shows that row", () => {
  const source = "| a |\n| --- |\n| one |\n| two |";
  const widget = new TableWidget(
    { source } as TableWidget["block"],
    0,
    {} as TableWidget["environment"],
  );
  // Header, then one row for every line after the delimiter.
  const rows = [0, 40, 80].map((top) => ({
    getBoundingClientRect: () => ({
      left: 5,
      right: 500,
      top,
      bottom: top + 40,
    }),
  }));
  const root = { querySelectorAll: () => rows } as unknown as HTMLElement;
  for (const [text, top] of [
    ["| a |", 0],
    ["| --- |", 0],
    ["| one |", 40],
    ["| two |", 80],
  ] as const) {
    assert.deepEqual(widget.coordsAt(root, source.indexOf(text)), {
      left: 5,
      right: 5,
      top,
      bottom: top + 40,
    });
  }
});
