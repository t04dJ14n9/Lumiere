import assert from "node:assert/strict";
import { test } from "node:test";
import { PdfSelectionState } from "../../src/host/viewer/selection";
import { noteLinkText, pageLinkText } from "../../src/shared/note-link-text";
import { agentText } from "../../src/shared/agent-text";
import {
  parsePagePassages,
  type PdfSelection,
} from "../../src/shared/selection";
import {
  extractPdfBacklinks,
  PdfBacklinkIndex,
} from "../../src/shared/pdf-backlink-index";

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

test("a page's passage goes in its link after the page, in the spec's one-hash form", () => {
  assert.equal(
    noteLinkText(selection("Scaled dot-product attention"), source, {
      passages: [
        { page: 4, fragment: { textStart: "Scaled dot-product attention" } },
      ],
    }),
    "> Scaled dot-product attention\n\n" +
      "[p. 4](/papers/attention.pdf#page=4:~:text=Scaled%20dot%2Dproduct%20attention)\n",
  );
  assert.equal(
    noteLinkText(selection("a long passage"), source, {
      passages: [
        { page: 4, fragment: { textStart: "a long", textEnd: "passage" } },
      ],
    }),
    "> a long passage\n\n[p. 4](/papers/attention.pdf#page=4:~:text=a%20long,passage)\n",
  );
});

test("a Chinese passage stays readable in the link; only what must be is encoded, and it decodes back", () => {
  const fragment = {
    textStart: "将一个查询和一组键值，中文标点",
    textEnd: "输出(都)是-向量,对。100%",
  };
  const text = noteLinkText(selection("将一个查询…向量,对。"), source, {
    passages: [{ page: 4, fragment }],
  });
  assert.ok(
    text.endsWith(
      "[p. 4](/papers/attention.pdf#page=4:~:text=" +
        "将一个查询和一组键值，中文标点," +
        "输出%28都%29是%2D向量%2C对。100%25)\n",
    ),
    text,
  );
  const [hit] = extractPdfBacklinks(text, "notes/n.md", "file:///n.md");
  assert.deepEqual(hit?.textFragment, fragment);
});

test("each page of a selection gets its own passage; a page without one is the page's link", () => {
  const two: PdfSelection = {
    kind: "text",
    text: "end of one page and start of the next",
    pages: [
      { page: 4, rects: [[72, 350, 200, 362]] },
      { page: 5, rects: [[72, 40, 180, 52]] },
      { page: 6, rects: [[72, 40, 180, 52]] },
    ],
  };
  assert.equal(
    noteLinkText(two, source, {
      passages: [
        { page: 4, fragment: { textStart: "end of one page" } },
        { page: 5, fragment: { textStart: "and start of the next" } },
      ],
    }),
    "> end of one page and start of the next\n\n" +
      "[p. 4](/papers/attention.pdf#page=4:~:text=end%20of%20one%20page), " +
      "[p. 5](/papers/attention.pdf#page=5:~:text=and%20start%20of%20the%20next), " +
      "[p. 6](/papers/attention.pdf#page=6)\n",
  );
});

test("a region and the agent text carry no passage, and nothing selected is the page link", () => {
  const region = {
    kind: "region",
    page: 9,
    rect: [92, 126, 520, 387],
    text: "x",
  } as const;
  assert.doesNotMatch(
    noteLinkText(region, source, {
      passages: [{ page: 9, fragment: { textStart: "x" } }],
    }),
    /:~:/u,
  );
  assert.doesNotMatch(
    agentText(selection("Scaled dot-product attention"), source),
    /:~:text=|selection=|search=/u,
  );
  assert.equal(
    pageLinkText(source, 4),
    "[p. 4](/papers/attention.pdf#page=4)\n",
  );
});

test("without a passage the link is the page's alone, and has no @ locator", () => {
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

// A copied highlight is a quote like any other: its link goes back to it.
test("a text mark's link names its passage, in place of the box", () => {
  const mark = {
    kind: "region",
    page: 9,
    rect: [92, 126, 520, 387],
    text: "base 6",
    mark: true,
  } as const;
  const passages = [{ page: 9, fragment: { textStart: "base 6" } }];
  for (const regionsEnabled of [false, true]) {
    assert.equal(
      noteLinkText(mark, source, { passages, regionsEnabled }),
      "> base 6\n\n[p. 9](/papers/attention.pdf#page=9:~:text=base%206)\n",
    );
  }
  // As reported by the viewer, and as the extension keeps it.
  const report = parsePagePassages(passages, mark);
  assert.deepEqual(report, passages);
  const state = new PdfSelectionState();
  state.set(mark, "file-hash", { passages: report! });
  assert.deepEqual(state.snapshot()?.passages, passages);
});
