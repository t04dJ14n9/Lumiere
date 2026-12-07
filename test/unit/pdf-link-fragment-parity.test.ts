import test from "node:test";
import assert from "node:assert/strict";
import { parsePdfLinkFragment } from "../../packages/markdown/src/shared/pdf-link-fragment";
import {
  noteLinkText,
  pageLinkText,
} from "../../packages/pdf/src/shared/note-link-text";
import {
  formatPdfDeepLink,
  parsePdfDeepLinkFragment,
} from "../../packages/pdf/src/shared/text-fragment";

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

/** The fragment of the first Markdown link in `text`, as the Backlinks view reads it. */
function fragmentOfFirstLink(text: string): string {
  const destination = /\]\(([^)]+)\)/.exec(text)![1]!;
  return destination.slice(destination.indexOf("#") + 1);
}

test("a link Copy Link for Notes writes gives its page and no quote", () => {
  const source = { path: "papers/attention.pdf" };
  const selection = {
    kind: "text" as const,
    text: "Scaled dot-product attention",
    pages: [
      {
        page: 4,
        rects: [[72, 83, 150, 95] as [number, number, number, number]],
      },
    ],
  };
  assert.deepEqual(
    parsePdfLinkFragment(fragmentOfFirstLink(noteLinkText(selection, source))),
    { page: 4 },
  );
  assert.deepEqual(
    parsePdfLinkFragment(fragmentOfFirstLink(pageLinkText(source, 9))),
    { page: 9 },
  );
});

test("a passage link Lumiere PDF writes gives its page and the passage it quoted", () => {
  for (const text of [
    "Scaled dot-product attention",
    "one, two (three) 'four' *five* !six",
    "tabs\tand\nlines   break",
  ]) {
    const link = formatPdfDeepLink("/papers/a.pdf", { page: 6, text });
    assert.deepEqual(
      parsePdfLinkFragment(link.slice(link.indexOf("#") + 1)),
      { page: 6, quote: text.replace(/\s+/gu, " ") },
      text,
    );
  }
});
