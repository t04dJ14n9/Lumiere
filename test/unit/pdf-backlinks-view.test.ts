import assert from "node:assert/strict";
import test from "node:test";
import { BacklinksTree } from "../../packages/markdown/src/plugins/backlinks/tree";
import { OutgoingLinksTree } from "../../packages/markdown/src/plugins/outgoingLinks/tree";
import {
  memoryVaults,
  uriOf,
} from "../../packages/markdown/test/unit/views/fakes";
import { readPdfLinkFragment } from "../../packages/pdf/src/shared/pdf-link-reader";
import { formatPdfDeepLink } from "../../packages/pdf/src/shared/text-fragment";

// VSCodian's Backlinks view lists the links of a PDF with VSCodian PDF's own
// reader, which the extension's composition root provides: a row names the
// page and passage the viewer would open.

/** What the view says for each link of `text`, in order, beside a PDF `a.pdf`. */
async function rowsFor(text: string): Promise<(string | undefined)[]> {
  const { vaults } = memoryVaults({ "a.pdf": "", "N.md": text });
  const tree = new BacklinksTree(vaults, undefined, undefined, {
    read: readPdfLinkFragment,
  });
  await tree.setTarget(uriOf("a.pdf"), "pdf");
  const [linked] = await tree.roots();
  const [note] = await tree.children(linked!);
  const lines = await tree.children(note!);
  return lines.map((line) =>
    line.description === undefined ? undefined : line.label,
  );
}

test("a PDF's links read as the viewer reads them: page, box and passage", async () => {
  assert.deepEqual(
    await rowsFor(
      [
        "[a](a.pdf#page=3)",
        "[b](a.pdf#page=3&viewrect=72,83,134,21)",
        "[c](a.pdf#page=0)",
        "[d](a.pdf#height=400)",
        "[e](a.pdf#page=3:~:text=Scaled%20dot%2Dproduct%20attention)",
        "[f](a.pdf#page=3:~:text=start,end)",
        "[[a.pdf#page=7|seven]]",
        // The spec form, one `#` before the page and the directive after it.
        "[g](a.pdf#page=3:~:text=Scaled%20dot%2Dproduct%20attention)",
        "[h](a.pdf#page=3:~:text=start,end)",
        "[[a.pdf#page=7:~:text=from%20here,to%20there|seven]]",
        "[i](a.pdf#page=3&viewrect=72,83,134,21:~:text=boxed)",
      ].join("\n"),
    ),
    // By page; the two that name none (c and d) come first, in note order.
    [
      undefined,
      undefined,
      "p. 3",
      "p. 3",
      "p. 3 · “Scaled dot-product attention”",
      "p. 3 · “start … end”",
      "p. 3 · “Scaled dot-product attention”",
      "p. 3 · “start … end”",
      "p. 3 · “boxed”",
      "p. 7",
      "p. 7 · “from here … to there”",
    ],
  );
});

test("a passage link VSCodian PDF writes gives its page and the passage it quoted", async () => {
  for (const text of [
    "Scaled dot-product attention",
    "one, two (three) 'four' *five* !six",
    "a-b, c) d",
  ]) {
    const link = formatPdfDeepLink("a.pdf", { page: 6, text });
    assert.deepEqual(await rowsFor(`[x](${link})`), [`p. 6 · “${text}”`], text);
  }
});

test("a long selection's link, written as start and end, reads as the passage from one to the other", async () => {
  const link = formatPdfDeepLink("a.pdf", {
    page: 6,
    text: { textStart: "Scaled dot-product", textEnd: "of the values, 日本語" },
  });
  assert.match(link, /#page=6:~:text=/u);
  assert.deepEqual(await rowsFor(`[x](${link})`), [
    "p. 6 · “Scaled dot-product … of the values, 日本語”",
  ]);
});

test("Forward Links finds a passage link VSCodian PDF writes, and opens it as written", async () => {
  const text = "one, two - three";
  const link = formatPdfDeepLink("a.pdf", { page: 6, text });
  const { vaults } = memoryVaults({ "a.pdf": "", "N.md": `[x](${link})` });
  const tree = new OutgoingLinksTree(vaults, undefined, undefined, {
    read: readPdfLinkFragment,
  });
  await tree.setNote(uriOf("N.md"));
  const [row] = await tree.children(tree.roots()[0]!);
  assert.deepEqual(
    [row!.icon, row!.label, row!.description, row!.command?.args?.[1]],
    ["link", "a.pdf", `p. 6 · “${text}”`, link.slice(link.indexOf("#") + 1)],
  );
});
