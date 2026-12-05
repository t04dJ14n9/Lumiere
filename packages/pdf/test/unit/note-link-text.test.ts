import assert from "node:assert/strict";
import { test } from "node:test";
import { noteLinkText, pageLinkText } from "../../src/shared/note-link-text";
import { agentText } from "../../src/shared/agent-text";
import type { PdfSelection } from "../../src/shared/selection";
import { PdfBacklinkIndex } from "../../src/shared/pdf-backlink-index";

const source = { path: "papers/attention.pdf" };

const selection = (text: string, page = 4): PdfSelection => ({
  kind: "text",
  text,
  pages: [{ page, rects: [[72, 83, 150, 95]] }],
});

test("a text selection is the quote, a blank line, the page link and a newline", () => {
  assert.equal(
    noteLinkText(selection("first quoted line\n\nthird quoted line"), source),
    "> first quoted line\n>\n> third quoted line\n\n[p. 4](/papers/attention.pdf#page=4)\n",
  );
});

test("the quote is the agent text's: normalised line endings, no trailing newlines", () => {
  const text = "one\r\ntwo\r\n\r\n";
  assert.equal(
    noteLinkText(selection(text), source),
    "> one\n> two\n\n[p. 4](/papers/attention.pdf#page=4)\n",
  );
  const quoteOf = (copied: string) =>
    copied.split("\n").filter((line) => line.startsWith(">"));
  assert.deepEqual(
    quoteOf(noteLinkText(selection(text), source)),
    quoteOf(agentText(selection(text), source)),
  );
});

test("a selection across pages has one link per page, on one line", () => {
  assert.equal(
    noteLinkText(
      {
        kind: "text",
        text: "end of one page and start of the next",
        pages: [
          { page: 4, rects: [[72, 350, 200, 362]] },
          { page: 5, rects: [[72, 40, 180, 52]] },
        ],
      },
      source,
    ),
    "> end of one page and start of the next\n\n" +
      "[p. 4](/papers/attention.pdf#page=4), [p. 5](/papers/attention.pdf#page=5)\n",
  );
});

test("nothing selected is the reading page's link alone", () => {
  assert.equal(
    pageLinkText(source, 4),
    "[p. 4](/papers/attention.pdf#page=4)\n",
  );
});

test("a region adds viewrect only when regions are enabled", () => {
  const region = {
    kind: "region",
    page: 9,
    rect: [92, 126, 520, 387],
    text: "N d_model\nbase 6 512",
  } as const;
  assert.equal(
    noteLinkText(region, source, { regionsEnabled: true }),
    "> N d_model\n> base 6 512\n\n" +
      "[p. 9](/papers/attention.pdf#page=9&viewrect=92,126,428,261)\n",
  );
  assert.equal(
    noteLinkText(region, source),
    "> N d_model\n> base 6 512\n\n[p. 9](/papers/attention.pdf#page=9)\n",
  );
  assert.equal(
    noteLinkText(
      { kind: "region", page: 7, rect: [150, 200, 250, 300] },
      source,
      {
        regionsEnabled: true,
      },
    ),
    "[p. 7](/papers/attention.pdf#page=7&viewrect=150,200,100,100)\n",
  );
});

test("the link has no text fragment and no @ locator", () => {
  const text = noteLinkText(selection("Scaled dot-product attention"), source);
  assert.doesNotMatch(text, /:~:text=|selection=|search=|^@/mu);
});

test("a path with spaces and parentheses stays inside the link's destination", () => {
  const spaced = { path: "papers/my paper (v2).pdf" };
  assert.equal(
    pageLinkText(spaced, 3),
    "[p. 3](/papers/my%20paper%20%28v2%29.pdf#page=3)\n",
  );
  assert.equal(
    noteLinkText(selection("quoted", 3), { path: "C#/issue#1.pdf" }),
    "> quoted\n\n[p. 3](/C%23/issue%231.pdf#page=3)\n",
  );
});

test("a note's PDF backlink index reads the copied link back to the same PDF and pages", () => {
  const spaced = { path: "papers/my paper (v2).pdf" };
  const copied = noteLinkText(
    {
      kind: "text",
      text: "two pages",
      pages: [
        { page: 4, rects: [[72, 350, 200, 362]] },
        { page: 5, rects: [[72, 40, 180, 52]] },
      ],
    },
    spaced,
  );
  const index = new PdfBacklinkIndex();
  index.replaceNote("file:///v/notes/Note.md", "notes/Note.md", copied, "v");
  assert.deepEqual(
    index.lookup(spaced.path, "v").map((hit) => hit.page),
    [4, 5],
  );
});
