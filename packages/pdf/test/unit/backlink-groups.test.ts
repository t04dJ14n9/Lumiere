import assert from "node:assert/strict";
import { test } from "node:test";
import { groupPlaces } from "../../src/shared/backlink-groups";
import type { PdfBacklinkHit } from "../../src/shared/pdf-backlink-index";

const hit = (linkOffset: number, color?: string): PdfBacklinkHit => ({
  noteUri: "file:///n.md",
  notePath: "n.md",
  pdfKey: "p.pdf",
  page: 1,
  linkOffset,
  ...(color ? { color } : {}),
});
const line = { x: 10, y: 20, w: 100, h: 12 };

test("links to one place share a highlight, in the first colour one gives", () => {
  const near = { ...line, x: 10.2 };
  const groups = groupPlaces([
    { hit: hit(1), rects: [line] },
    { hit: hit(2, "red"), rects: [near] },
    { hit: hit(3, "note"), rects: [line] },
    { hit: hit(4), rects: [line, { ...line, y: 34 }] },
  ]);
  assert.deepEqual(
    groups.map(({ hits, color }) => [hits.map((h) => h.linkOffset), color]),
    [
      [[1, 2, 3], "red"],
      [[4], undefined],
    ],
  );
  assert.equal(new Set(groups.map(({ key }) => key)).size, 2);
});

test("a box and a line of the same size are two highlights", () => {
  const groups = groupPlaces([
    { hit: hit(1), rects: [line] },
    { hit: hit(2), rects: [line], outline: true },
  ]);
  assert.deepEqual(
    groups.map(({ outline }) => outline),
    [undefined, true],
  );
});
