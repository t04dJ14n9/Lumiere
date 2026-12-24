/**
 * The matcher over a note's parsed links: which of them open one PDF, at which
 * page and passage. How a note's text becomes those links is tested at the
 * root (test/unit/pdf-note-links.test.ts).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pdfBacklinkHits } from "../../src/shared/pdf-backlink-index";

/** The hits on the vault's `pdf` of one note's links, in the order written. */
function hitsOn(pdf: string, targets: string[], notePath = "notes/n.md") {
  const links = targets.map((target, index) => ({
    target,
    linkOffset: index * 10,
  }));
  return pdfBacklinkHits(
    { folder: "vault", path: pdf },
    [{ noteUri: "file:///notes/n.md", notePath, links }],
    () => false,
  );
}

test("only the PDF's own links are hits, and only those that name a page", () => {
  const targets = [
    "/papers/a.pdf#page=1",
    "/papers/b.pdf#page=2",
    "/papers/a.pdf",
    "/papers/a.pdf#some-heading",
    "/notes/a.md#page=3",
  ];
  assert.deepEqual(hitsOn("papers/a.pdf", targets), [
    {
      noteUri: "file:///notes/n.md",
      notePath: "notes/n.md",
      linkOffset: 0,
      pdfKey: "papers/a.pdf",
      page: 1,
    },
  ]);
  assert.equal(hitsOn("papers/b.pdf", targets)[0]!.linkOffset, 10);
});

test("../, ./ and a bare name are read from the note's folder", () => {
  const passage = "#page=3#:~:text=hi";
  const [up] = hitsOn("papers/a.pdf", [`../papers/a.pdf${passage}`]);
  assert.deepEqual(
    [up?.pdfKey, up?.page, up?.textFragment?.textStart],
    ["papers/a.pdf", 3, "hi"],
  );
  assert.equal(hitsOn("notes/sib.pdf", ["./sib.pdf#page=1"]).length, 1);
  assert.equal(hitsOn("notes/sib.pdf", ["sib.pdf#page=1"]).length, 1);
  assert.equal(hitsOn("papers/a.pdf", [`papers/a.pdf${passage}`]).length, 1);
});

test("links in the spec form, as Copy Link for Notes writes them, name their passages", () => {
  const targets = [
    "/p.pdf#page=2:~:text=Scaled%20dot%2Dproduct%20attention",
    "/p.pdf#page=2:~:text=将一个查询和一组,性函数计算得出。",
    "/p.pdf#page=3:~:text=the%20context-,Attention%20is,all%20you%20need",
    "/p.pdf#page=4#:~:text=older%20links%20still%20read",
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
      [4, { textStart: "older links still read" }],
      [5, { textStart: 'He said "no" *bold* [1] $x$!' }],
      [6, undefined],
    ],
  );
});
