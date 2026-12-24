/**
 * From a note's Markdown to the overlays of a PDF: the vault index parses the
 * note, `pdfVaults` hands over its links and the PDF's matcher reads each
 * destination's path, page and passage.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { pdfVaults } from "../../src/pdf-vaults";
import { vaultsHost } from "../../packages/markdown/src/plugins/vault/host";
import {
  MemoryFileSystem,
  memorySystem,
} from "../../packages/markdown/test/unit/vault/memory-fs";
import { noteLinkText } from "../../packages/pdf/src/shared/note-link-text";
import {
  parsePdfBacklinkHits,
  pdfBacklinkHits,
} from "../../packages/pdf/src/shared/pdf-backlink-index";
import { formatPdfDeepLink } from "../../packages/pdf/src/shared/text-fragment";

/** The overlays on `pdf`, a file of a vault whose one note is `notes/n.md`. */
async function hitsOn(pdf: string, markdown: string) {
  const fs = new MemoryFileSystem({ "notes/n.md": markdown, [pdf]: "" });
  // VS Code's URIs are percent-encoded, which a name with `%` in it needs.
  const listed = fs.listed.bind(fs);
  fs.listed = (path) => ({
    ...listed(path),
    uri: `memory:///vault/${encodeURI(path)}`,
  });
  const root = createRoot();
  root.provide("vaultSystem", memorySystem(fs).value);
  root.plugin(vaultsHost);
  await root.settled();
  const links = await pdfVaults(root).linksTo(
    `memory:///vault/${encodeURI(pdf)}`,
  );
  const { vault, notes, hasFile } = links;
  assert.ok(vault);
  const hits = pdfBacklinkHits(
    { folder: vault.root, path: vault.path },
    notes,
    hasFile,
  );
  await root.dispose();
  return hits;
}

async function pagesOf(markdown: string): Promise<number[]> {
  const hits = await hitsOn("papers/a.pdf", markdown);
  return hits.map((hit) => hit.page);
}

test("a note's link with a page and a passage is found; a link to another file or without a page is not", async () => {
  const md = [
    "See [x](papers/a.pdf#page=3#:~:text=hello)",
    "and [y](notes/other.md#page=1)",
    "and [z](papers/a.pdf#some-heading)",
  ].join("\n");
  const hits = await hitsOn("papers/a.pdf", md);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.page, 3);
  assert.equal(hits[0]!.textFragment?.textStart, "hello");
});

test("a link's start,end passage reaches the viewer with both ends", async () => {
  const md = "[x](papers/a.pdf#page=3#:~:text=the-,Scaled,keys,-and)";
  const [hit] = await hitsOn("papers/a.pdf", md);
  const fragment = {
    textStart: "Scaled",
    textEnd: "keys",
    prefix: "the",
    suffix: "and",
  };
  assert.deepEqual(hit!.textFragment, fragment);
  // The hit as the viewer checks it on arrival.
  assert.deepEqual(parsePdfBacklinkHits([hit])?.[0]?.textFragment, fragment);
  assert.deepEqual(
    parsePdfBacklinkHits([
      { ...hit, textFragment: { textStart: "a", textEnd: 5 } },
    ]),
    [],
  );
});

test("what is not a link is skipped: code, comments, escapes", async () => {
  const md = [
    "```markdown",
    "[fenced](papers/a.pdf#page=2#:~:text=fenced)",
    "```",
    "Inline `[code](papers/a.pdf#page=3#:~:text=code)` and",
    "<!-- [comment](papers/a.pdf#page=4#:~:text=comment) -->",
    "\\[escaped](papers/a.pdf#page=5#:~:text=escaped)",
    "but [real](papers/a.pdf#page=6#:~:text=real) and",
    "![embed](papers/a.pdf#page=7#:~:text=embed)",
  ].join("\n");
  const hits = await hitsOn("papers/a.pdf", md);
  assert.deepEqual(
    hits.map((hit) => [hit.page, hit.linkOffset]),
    [
      [6, md.indexOf("[real]")],
      [7, md.indexOf("[embed]")],
    ],
  );
});

test("a comment opener inside code is text: later links stay", async () => {
  const fenced = [
    "```markdown",
    "<!-- an example comment",
    "```",
    "[a](papers/a.pdf#page=2)",
    "a stray --> in prose",
    "[b](papers/a.pdf#page=3)",
  ].join("\n");
  assert.deepEqual(await pagesOf(fenced), [2, 3]);
  const spans = [
    "Write `<!--` to open a comment.",
    "[a](papers/a.pdf#page=2)",
    "and `-->` to close it, then [b](papers/a.pdf#page=3)",
  ].join("\n");
  assert.deepEqual(await pagesOf(spans), [2, 3]);
});

test("a fence marker inside a comment is not a fence", async () => {
  const md = [
    "<!--",
    "```",
    "[hidden](papers/a.pdf#page=9)",
    "-->",
    "[real](papers/a.pdf#page=2)",
  ].join("\n");
  assert.deepEqual(await pagesOf(md), [2]);
});

test("a lone <!-- in prose is text, not a comment running to the end", async () => {
  const md = "Use <!-- to start one.\n[real](papers/a.pdf#page=2)";
  assert.deepEqual(await pagesOf(md), [2]);
});

test("a line that merely starts with an inline tag is a paragraph", async () => {
  const md = [
    "<span>caption</span> [a](papers/a.pdf#page=2)",
    "[b](papers/a.pdf#page=3)",
    "",
    '<a href="x">anchor</a> [c](papers/a.pdf#page=4)',
  ].join("\n");
  assert.deepEqual(await pagesOf(md), [2, 3, 4]);
});

test("HTML blocks still hide links until their end", async () => {
  const md = [
    "<div>",
    "[hidden](papers/a.pdf#page=9)",
    "",
    "<span>",
    "[also hidden](papers/a.pdf#page=9)",
    "",
    "<pre>",
    "[raw](papers/a.pdf#page=9)",
    "",
    "[raw too](papers/a.pdf#page=9)",
    "</pre>",
    "[after](papers/a.pdf#page=2)",
  ].join("\n");
  assert.deepEqual(await pagesOf(md), [2]);
});

test("a lone tag cannot interrupt a paragraph", async () => {
  const md = "prose\n<br>\n[kept](papers/a.pdf#page=2)";
  assert.deepEqual(await pagesOf(md), [2]);
});

const AWKWARD_PATH = "papers/my paper (v2) #1 100%.pdf";
const QUOTE = "a) first (b), then 'c' - d! *e*";

/** A note line linking `path` at page 3 and `text`, as a reader writes it. */
function linked(path: string, text: string): string {
  return `> [a.pdf · p.3](${formatPdfDeepLink(path, { page: 3, text })})`;
}

test("a passage with every kind of awkward character reaches the viewer as it was", async () => {
  const passage = {
    textStart: "论文 (a)-b, c&d #1 100% <x> | y \\ `z` ~ :~: [1] 中文，标点",
    textEnd: "end) of (the passage",
    prefix: "before-it",
  };
  const href = formatPdfDeepLink(AWKWARD_PATH, { page: 3, text: passage });
  const markdown = `> [a.pdf · p.3](${href}) and [after](papers/b.pdf#page=1)`;
  const [hit] = await hitsOn(AWKWARD_PATH, markdown);
  assert.deepEqual(hit?.textFragment, passage);
});

test("an awkward deep link's PDF, page and quote are found", async () => {
  const hits = await hitsOn(AWKWARD_PATH, linked(AWKWARD_PATH, QUOTE));
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.pdfKey, AWKWARD_PATH);
  assert.equal(hits[0]!.page, 3);
  assert.equal(hits[0]!.textFragment?.textStart, QUOTE);
});

test("a quote with a closing parenthesis does not end the link early", async () => {
  const [hit] = await hitsOn(
    "papers/a.pdf",
    linked("papers/a.pdf", "a) first"),
  );
  assert.equal(hit?.textFragment?.textStart, "a) first");
});

test("both destination forms, parentheses and titles are read", async () => {
  const note = [
    "[angle](<papers/my paper.pdf#page=2>)",
    "[encoded](papers/my%20paper.pdf#page=3)",
    "[balanced](papers/a(1).pdf#page=4)",
    String.raw`[escaped](papers/b\(2\).pdf#page=5)`,
    '[titled](papers/c.pdf#page=6 "A title")',
    "[spaced](  papers/d.pdf#page=7  )",
    "[unterminated](<papers/e.pdf#page=8)",
    "[not a pdf](papers/f.md#page=9)",
  ].join("\n");
  const expected = [
    ["papers/my paper.pdf", 2],
    ["papers/my paper.pdf", 3],
    ["papers/a(1).pdf", 4],
    ["papers/b(2).pdf", 5],
    ["papers/c.pdf", 6],
    ["papers/d.pdf", 7],
  ] as const;
  for (const pdf of new Set(expected.map(([path]) => path))) {
    const hits = await hitsOn(pdf, note);
    assert.deepEqual(
      hits.map((hit) => [hit.pdfKey, hit.page]),
      expected.filter(([path]) => path === pdf),
      pdf,
    );
  }
  assert.deepEqual(await hitsOn("papers/e.pdf", note), []);
  const [angle] = await hitsOn("papers/my paper.pdf", note);
  assert.equal(angle!.linkOffset, 0, "a hit points at its link's `[`");
});

test("a link path is decoded once", async () => {
  const md = "[x](papers/a%2520b.pdf#page=1) [y](papers/100%.pdf#page=2)";
  const [encoded] = await hitsOn("papers/a%20b.pdf", md);
  assert.equal(encoded?.pdfKey, "papers/a%20b.pdf");
  const stray = await hitsOn("papers/100%.pdf", md);
  assert.equal(stray[0]?.pdfKey, "papers/100%.pdf", "a stray % is kept");
});

test("the link Copy Link for Notes writes is read back to the same PDF and pages", async () => {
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
  const hits = await hitsOn(spaced.path, copied);
  assert.deepEqual(
    hits.map((hit) => hit.page),
    [4, 5],
  );
});
