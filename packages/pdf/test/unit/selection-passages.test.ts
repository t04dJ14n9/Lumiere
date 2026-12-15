import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageRef, PageTextSnapshot } from "@embedpdf/engine";
import type { TextRange } from "@embedpdf/plugin-selection/contract";
import { readPassages } from "../../src/webview/selection-passages";

const page = (objectNumber: number) => ({ objectNumber }) as unknown as PageRef;
const one = page(11);
const two = page(12);
const three = page(13);

/** Its character 3 is one PDFium keeps that has no text, so text offsets run one behind from character 4. */
const FIRST: PageTextSnapshot = {
  text: "ab cd is the first page. Some of its end is selected here",
  charCount: 58,
  charMap: [[4, 3]],
};
const SECOND: PageTextSnapshot = {
  text: "Selected first words of page two. Not selected after that.",
  charCount: 58,
};
const THIRD: PageTextSnapshot = { text: "the whole third page", charCount: 20 };
const TEXTS = new Map([
  [one.objectNumber, FIRST],
  [two.objectNumber, SECOND],
  [three.objectNumber, THIRD],
]);
const text = {
  textOf: async (ref: PageRef) => {
    const snapshot = TEXTS.get(ref.objectNumber);
    if (!snapshot) {
      throw new Error("copy forbidden");
    }
    return snapshot;
  },
};

test("each page of a selection gets the part of it that lies on that page", async () => {
  // From the character of "Some" on the first page, to just after
  // "page two." on the second, with the whole third page in between.
  const range: TextRange = {
    start: { page: one, index: 26 },
    end: { page: three, index: 20 },
  };
  assert.deepEqual(
    await readPassages(text, range, [
      { ref: one, number: 4 },
      { ref: two, number: 5 },
      { ref: three, number: 6 },
    ]),
    [
      {
        page: 4,
        fragment: { textStart: "Some of its end is selected here" },
      },
      {
        page: 5,
        fragment: {
          textStart:
            "Selected first words of page two. Not selected after that.",
        },
      },
      { page: 6, fragment: { textStart: "the whole third page" } },
    ],
  );
});

test("a selection inside one page, and one that ends on the next page's first character", async () => {
  assert.deepEqual(
    await readPassages(
      text,
      { start: { page: two, index: 0 }, end: { page: two, index: 8 } },
      [{ ref: two, number: 5 }],
    ),
    [{ page: 5, fragment: { textStart: "Selected" } }],
  );
  assert.deepEqual(
    await readPassages(
      text,
      { start: { page: one, index: 0 }, end: { page: two, index: 0 } },
      [
        { ref: one, number: 4 },
        { ref: two, number: 5 },
      ],
    ),
    [
      {
        page: 4,
        fragment: {
          textStart: "ab cd is the first",
          textEnd: "its end is selected here",
        },
      },
    ],
  );
});

test("a page whose text cannot be read is left to its page link", async () => {
  const lost = page(99);
  const passages = await readPassages(
    text,
    { start: { page: two, index: 0 }, end: { page: two, index: 8 } },
    [
      { ref: lost, number: 3 },
      { ref: two, number: 5 },
    ],
  );
  assert.deepEqual(
    passages.map(({ page: number }) => number),
    [5],
  );
});
