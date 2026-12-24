/**
 * What a note's links to one PDF name: the page and the passage. Which links
 * open the PDF, and how a note's text becomes links, is tested at the root
 * (test/unit/pdf-vaults.test.ts and pdf-note-links.test.ts).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  outsidePdfHits,
  pdfBacklinkHits,
} from "../../src/shared/pdf-backlink-index";

/** One note with links to these destinations, 10 characters apart. */
function noteLinkingTo(...targets: string[]) {
  const links = targets.map((target, index) => ({
    target,
    linkOffset: index * 10,
  }));
  return { noteUri: "file:///notes/n.md", notePath: "notes/n.md", links };
}

const hitsOn = (pdf: string, targets: string[]) =>
  pdfBacklinkHits(pdf, [noteLinkingTo(...targets)]);

test("only the links that name a page are hits", () => {
  const targets = [
    "/papers/a.pdf#page=1",
    "/papers/a.pdf",
    "/papers/a.pdf#some-heading",
    "../papers/a.pdf#page=3:~:text=hi",
  ];
  const note = { noteUri: "file:///notes/n.md", notePath: "notes/n.md" };
  assert.deepEqual(hitsOn("papers/a.pdf", targets), [
    { ...note, linkOffset: 0, pdfKey: "papers/a.pdf", page: 1 },
    {
      ...note,
      linkOffset: 30,
      pdfKey: "papers/a.pdf",
      page: 3,
      textFragment: { textStart: "hi" },
    },
  ]);
});

test("a PDF outside every workspace folder is found by its absolute path alone", () => {
  const pagesOn = (pdf: string, ...targets: string[]) =>
    outsidePdfHits(pdf, [noteLinkingTo(...targets)]).map((hit) => hit.page);
  assert.deepEqual(
    pagesOn(
      "/Users/me/a b%.pdf",
      "/Users/me/a%20b%25.pdf#page=2",
      "file:///Users/me/a%20b%25.pdf#page=3",
      "a%20b%25.pdf#page=4",
      "/Users/me/other.pdf#page=5",
      "/Users/me/a b%.pdf#page=6",
    ),
    [2, 3, 6],
  );
  assert.deepEqual(
    pagesOn(
      "C:/Users/me/a.pdf",
      "C:/Users/me/a.pdf#page=1",
      "file:///C:/Users/me/a.pdf#page=2",
      "C:%5CUsers%5Cme%5Ca.pdf#page=3",
    ),
    [1, 2, 3],
  );
});

test("links in the spec form, as Copy Link for Notes writes them, name their passages", () => {
  const targets = [
    "/p.pdf#page=2:~:text=Scaled%20dot%2Dproduct%20attention",
    "/p.pdf#page=2:~:text=将一个查询和一组,性函数计算得出。",
    "/p.pdf#page=3:~:text=the%20context-,Attention%20is,all%20you%20need",
    '/p.pdf#page=5:~:text=He%20said%20"no"%20*bold*%20[1]%20$x$!',
    "/p.pdf#page=6",
  ];
  assert.deepEqual(
    hitsOn("p.pdf", targets).map(({ page, textFragment }) => [
      page,
      textFragment,
    ]),
    [
      [2, { textStart: "Scaled dot-product attention" }],
      [2, { textStart: "将一个查询和一组", textEnd: "性函数计算得出。" }],
      [
        3,
        {
          prefix: "the context",
          textStart: "Attention is",
          textEnd: "all you need",
        },
      ],
      [5, { textStart: 'He said "no" *bold* [1] $x$!' }],
      [6, undefined],
    ],
  );
});
