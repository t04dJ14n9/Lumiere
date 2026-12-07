import test from "node:test";
import assert from "node:assert/strict";
import { parsePdfLinkFragment } from "../../packages/markdown/src/shared/pdf-link-fragment";
import { parsePdfDeepLinkFragment } from "../../packages/pdf/src/shared/text-fragment";

// Lumiere reads a note's PDF links in two packages that do not import each
// other: Lumiere PDF opens them, and Lumiere's Backlinks view lists them.

const FRAGMENTS = [
  "page=3",
  "page=3&viewrect=72,83,134,21",
  "viewrect=1,2,3,4&page=9",
  "page=0",
  "page=2.5",
  "page=%E0%A4%A",
  "height=400",
  "page=3#:~:text=Scaled%20dot%2Dproduct%20attention",
  "page=3#:~:text=one%2C%20two",
  "page=3#:~:text=start,end",
  "page=3#:~:text=before-,quote,-after",
  "page=3#:~:text=a,b,c",
  "page=3#:~:text=a,",
  "page=3#:~:text=%E0%A4%A",
  "page=3#:~:selector=x",
  ":~:text=quote",
];

test("the Backlinks view reads a PDF link's page and quote as Lumiere PDF does", () => {
  for (const fragment of FRAGMENTS) {
    const reader = parsePdfDeepLinkFragment(fragment);
    const passage = reader.textFragment;
    const quote = passage
      ? [passage.textStart, passage.textEnd].filter(Boolean).join(" … ")
      : undefined;
    assert.deepEqual(
      parsePdfLinkFragment(fragment),
      {
        ...(reader.page === undefined ? {} : { page: reader.page }),
        ...(quote === undefined ? {} : { quote }),
      },
      fragment,
    );
  }
});
