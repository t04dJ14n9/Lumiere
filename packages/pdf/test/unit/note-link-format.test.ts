import assert from "node:assert/strict";
import { test } from "node:test";
import {
  joinLines,
  noteLinkText,
  pageLinkText,
  pdfRect,
} from "../../src/shared/note-link-text";
import type { PdfSelection } from "../../src/shared/selection";
import { parseLocationFragment } from "../../src/shared/pdf-location";

const source = { path: "paper.pdf" };
const text = (value: string): PdfSelection => ({
  kind: "text",
  text: value,
  pages: [{ page: 3, rects: [[0, 0, 10, 10]] }],
});

test("a link names the selection's numbers, color and passage, in PDF++'s order", () => {
  const copied = noteLinkText(text("Scaled dot-product"), source, {
    format: "link",
    color: "red",
    numbers: [{ page: 3, selection: [4, 0, 5, 20] }],
    passages: [{ page: 3, fragment: { textStart: "Scaled dot-product" } }],
  });
  assert.equal(
    copied,
    "[p. 3](/paper.pdf#page=3&selection=4,0,5,20&color=red&%3A~%3Atext=Scaled%20dot%2Dproduct)\n",
  );
});

test("a color name with link syntax stays inside the link and reads back", () => {
  const copied = noteLinkText(text("a"), source, {
    format: "link",
    color: "to do (now)",
  });
  const destination = /\]\(([^)]*)\)/.exec(copied)![1]!;
  assert.equal(
    parseLocationFragment(destination.slice(destination.indexOf("#")))!.color,
    "to do (now)",
  );
});

test("callout is PDF++'s quote in callout, ending where a comment is typed", () => {
  assert.equal(
    noteLinkText(text("quoted"), source, { format: "callout", color: "red" }),
    "> [!PDF|red] [p. 3](/paper.pdf#page=3&color=red)\n> > quoted\n> \n> ",
  );
  assert.equal(
    noteLinkText(text("one\n\ntwo"), source, { format: "callout" }),
    "> [!PDF|] [p. 3](/paper.pdf#page=3)\n> > one\n> >\n> > two\n> \n> ",
  );
});

test("a region is PDF++'s cropped embed, in whole PDF points", () => {
  const region: PdfSelection = {
    kind: "region",
    page: 3,
    rect: [10.4, 20.6, 110.2, 70.1],
    text: "Figure",
  };
  const rect = pdfRect({ left: 40, top: 660 }, region.rect);
  assert.deepEqual(rect, [50, 590, 150, 639]);
  assert.equal(
    noteLinkText(region, source, { regionsEnabled: true, rect }),
    "![p. 3](/paper.pdf#page=3&rect=50,590,150,639)\n",
  );
  assert.equal(
    noteLinkText(region, source, { rect }),
    "> Figure\n\n[p. 3](/paper.pdf#page=3)\n",
  );
});

test("the quote joins wrapped lines, drops line-end hyphens and keeps paragraphs", () => {
  assert.equal(joinLines("one\r\ntwo  \nthree"), "one two three");
  assert.equal(joinLines("a mecha-\nnism"), "a mechanism");
  assert.equal(joinLines("a mecha￾\nnism"), "a mechanism");
  assert.equal(joinLines("self-\nAttention"), "self-Attention");
  assert.equal(joinLines("pages 3-\n4"), "pages 3-4");
  assert.equal(joinLines("a dash -\nhere"), "a dash - here");
  assert.equal(
    joinLines("一种很好的\n方法，\n它可以"),
    "一种很好的方法，它可以",
  );
  assert.equal(
    joinLines("これは日本語の文章で\nす。"),
    "これは日本語の文章です。",
  );
  assert.equal(joinLines("然后 English\n结尾"), "然后 English 结尾");
  assert.equal(joinLines("한국어\n문장"), "한국어 문장");
  assert.equal(joinLines("\none\n \n\ntwo\n"), "one\n\ntwo");
});

test("the reading page's link takes no quote in any format", () => {
  assert.equal(pageLinkText(source, 4), "[p. 4](/paper.pdf#page=4)\n");
});

test("a selection too long to quote is linked without the quote", () => {
  const link = noteLinkText(text("a"), source, { format: "link" });
  assert.equal(noteLinkText(text("a".repeat(100_001)), source), link);
  assert.ok(noteLinkText(text("a".repeat(100_000)), source).startsWith("> a"));
});
