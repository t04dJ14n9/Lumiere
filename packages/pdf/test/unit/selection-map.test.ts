import assert from "node:assert/strict";
import { test } from "node:test";
import { createItemMap, type TextItem } from "../../src/shared/item-map";
import {
  paintRanges,
  selectionPlace,
  selectionOfRange,
} from "../../src/shared/selection-map";

/**
 * A page as the two engines read it: `lines` are PDF.js items, one per line,
 * of 10 x 10 point glyphs from x = 100, baselines at y = 700, 680, …; the
 * engine's characters are in page space (from the crop box's top left).
 */
const CROP = [0, 0, 600, 800] as const;

function item(str: string, line: number, x = 100): TextItem {
  return {
    str,
    transform: [10, 0, 0, 10, x, 700 - 20 * line],
    width: str.length * 10,
    height: 10,
    vertical: false,
  };
}

/** The characters of `text` as the engine has them on `line`. */
function chars(text: string, line: number) {
  return [...text].map((char, index) => ({
    text: char,
    x: 105 + 10 * index,
    y: 800 - (700 - 20 * line) - 3,
  }));
}

/** Line 0 and line 1, with the line break the engine keeps between them. */
const page = () =>
  createItemMap(
    [item("Scaled dot", 0), item("", 0), item("product", 1)],
    [...chars("Scaled dot", 0), undefined, undefined, ...chars("product", 1)],
    CROP,
  );

test("a selection is mapped to the engine's characters", () => {
  assert.deepEqual(selectionPlace(page(), [0, 0, 0, 6]), {
    first: 0,
    last: 5,
    ranges: [{ start: 0, count: 6 }],
  });
  assert.deepEqual(selectionPlace(page(), [0, 7, 2, 3]), {
    first: 7,
    last: 14,
    // The break between the lines holds nothing, so one range covers both.
    ranges: [{ start: 7, count: 8 }],
  });
});

test("an end offset of 0 means the end of the item before", () => {
  assert.deepEqual(selectionPlace(page(), [0, 0, 1, 0]), {
    first: 0,
    last: 9,
    ranges: [{ start: 0, count: 10 }],
  });
});

test("an offset past the text is the text's end; a wrong item is no place", () => {
  assert.deepEqual(selectionPlace(page(), [2, 0, 2, 99]), {
    first: 12,
    last: 18,
    ranges: [{ start: 12, count: 7 }],
  });
  assert.equal(selectionPlace(page(), [2, 0, 0, 1]), undefined);
  assert.equal(selectionPlace(page(), [0, 0, 7, 1]), undefined);
  assert.equal(selectionPlace(page(), [0, 0, 0, 0]), undefined);
});

test("a ligature, a space PDF.js adds and a joined hyphen are aligned", () => {
  const map = createItemMap(
    [item("ﬁne a-", 0)],
    // "fi" is two characters for the engine, the hyphen has no text, and the
    // space has no box.
    [
      { text: "f", x: 103, y: 97 },
      { text: "i", x: 108, y: 97 },
      { text: "n", x: 115, y: 97 },
      { text: "e", x: 125, y: 97 },
      undefined,
      { text: "a", x: 145, y: 97 },
      { text: "-", x: 155, y: 97 },
    ],
    CROP,
  );
  assert.deepEqual(selectionPlace(map, [0, 0, 0, 1]), {
    first: 0,
    last: 1,
    ranges: [{ start: 0, count: 2 }],
  });
  assert.deepEqual(selectionPlace(map, [0, 3, 0, 6]), {
    first: 5,
    last: 6,
    ranges: [{ start: 5, count: 2 }],
  });
});

test("a glyph the engines read differently is paired in order", () => {
  const map = createItemMap([item("x=α+y", 0)], chars("x=a+y", 0), CROP);
  assert.deepEqual(selectionPlace(map, [0, 2, 0, 3]), {
    first: 2,
    last: 2,
    ranges: [{ start: 2, count: 1 }],
  });
});

test("a repeated word is told apart by its item's box", () => {
  const map = createItemMap(
    [item("the", 0), item("the", 1)],
    [...chars("the", 0), ...chars("the", 1)],
    CROP,
  );
  assert.equal(selectionPlace(map, [1, 0, 1, 3])?.first, 3);
});

test("a crop box's origin is taken off", () => {
  const map = createItemMap(
    [item("ab", 0)],
    // Page space starts at the crop box's left and top.
    [
      { text: "a", x: 65, y: 737 - 700 - 3 },
      { text: "b", x: 75, y: 737 - 700 - 3 },
    ],
    [40, 60, 440, 737],
  );
  assert.equal(selectionPlace(map, [0, 1, 0, 2])?.first, 1);
});

test("an end with no character of its own takes the next inwards", () => {
  const map = createItemMap(
    // The first item's glyphs are nowhere the engine has characters.
    [item("zz", 5), item("abc", 0)],
    chars("abc", 0),
    CROP,
  );
  assert.equal(selectionPlace(map, [0, 0, 1, 2])?.first, 0);
});

test("a range of characters is written as Obsidian's numbers", () => {
  assert.deepEqual(selectionOfRange(page(), 0, 6), [0, 0, 0, 6]);
  // Across the two lines, ending in the last item.
  assert.deepEqual(selectionOfRange(page(), 7, 15), [0, 7, 2, 3]);
  // The break alone is in no item.
  assert.equal(selectionOfRange(page(), 10, 12), undefined);
});

test("characters next to each other are one range, spaces bridged", () => {
  assert.deepEqual(
    paintRanges([1, 2, 5, 9], (char) => char === 3 || char === 4),
    [
      { start: 1, count: 5 },
      { start: 9, count: 1 },
    ],
  );
});
