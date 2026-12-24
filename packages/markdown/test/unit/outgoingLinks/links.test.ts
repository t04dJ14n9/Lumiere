import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { outgoingLinksHost } from "../../../src/plugins/outgoingLinks/host";
import { provideHostServices } from "../../../src/shared/host";
import {
  CREATE_COMMAND,
  OPEN_COMMAND,
  OutgoingLinksTree,
  type OutgoingSortOrder,
} from "../../../src/plugins/outgoingLinks/tree";
import type { PdfLinkFragments } from "../../../src/shared/pdf-link-fragments";
import { fakeViews, memoryVaults, uriOf } from "../views/fakes";

/**
 * VSCodian PDF's reader, as the extension provides it, here a table of what it
 * answers: a fragment it does not know names nothing. The reader itself is
 * tested where both products are present (test/unit/pdf-backlinks-view.test.ts).
 */
const reads: Record<string, { page?: number; quote?: string }> = {
  "page=3": { page: 3 },
  "page=4": { page: 4 },
  "page=5&:~:text=a%2Cb%20c": { page: 5, quote: "a,b c" },
  ":~:text=alone": { quote: "alone" },
};
const fragments: PdfLinkFragments = {
  read: (fragment) => reads[fragment] ?? {},
};

/** The rows under "Links" of `Active.md`, and the header's count. */
async function links(
  notes: Record<string, string>,
  order: OutgoingSortOrder = "document",
  reader: PdfLinkFragments | undefined = fragments,
) {
  const { vaults } = memoryVaults(notes);
  const tree = new OutgoingLinksTree(vaults, () => order, undefined, reader);
  await tree.setNote(uriOf("Active.md"));
  const [header] = tree.roots();
  const rows = await tree.children(header!);
  return {
    count: header!.description,
    rows,
    shown: rows.map((row) => [row.icon, row.label, row.description]),
    labels: rows.map((row) => row.label),
  };
}

test("links are listed in the order they first appear, those in properties first", async () => {
  const { labels, count } = await links({
    "Active.md": [
      "---",
      'up: "[[Prop B]]"',
      "list:",
      '  - "[[Prop A]]"',
      '  - "[m](Prop%20C.md)"',
      '  - "see [[Not one]]"',
      '  - "[[Not]] and [[Not two]]"',
      '  - "[x](https://example.com)"',
      'deep: { a: { b: "[[Deep]]" } }',
      // An embed written as a property value is not a link.
      'cover: "![[Cover.png]]"',
      'banner: "![a](Banner.png)"',
      "---",
      "[[Zed]]",
      "![[pic.png]] [[Table]]",
      "",
      "> [!note]",
      "> - [[Callout]]",
      "",
      "Text[^1]",
      "",
      "[^1]: [[Foot]]",
      "",
      "%% [[Comment]] %%",
      "`[[Code]]`",
      "",
      "```",
      "[[Fence]]",
      "```",
      "| a |",
      "| - |",
      "| [[Cell\\|shown]] |",
      "",
      "[[Last]] and ![[Zed]]",
    ].join("\n"),
    "pic.png": "",
  });
  assert.deepEqual(labels, [
    "Prop B",
    "Prop A",
    "Prop C",
    "Deep",
    "Zed",
    "pic.png",
    "Table",
    "Callout",
    "Foot",
    "Comment",
    "Cell",
    "Last",
  ]);
  assert.equal(count, "12");
});

test("one row for each file or missing name and each # part, decided by its first link", async () => {
  const { shown, count } = await links({
    "Active.md":
      "[[Note]] [[Note|other]] ![[Note]] [[folder/Note]] [x](folder/Note.md) " +
      "[[Note#One]] [[Note#Two]] [[Note#one]] " +
      "[[Gone]] [[gone]] [[Gone#a]] [x](Gone.md)",
    "folder/Note.md": "## One\n",
  });
  assert.deepEqual(shown, [
    ["link", "Note", "folder"],
    ["text-size", "One", "Note"],
    ["question", "#Two", "Note"],
    ["text-size", "One", "Note"],
    ["new-file", "Gone", undefined],
    ["new-file", "gone", undefined],
    ["new-file", "Gone", undefined],
  ]);
  assert.equal(count, "7");
});

test("a row shows what it names: a file, a heading, a block, a part not found, a missing file", async () => {
  const { rows, shown } = await links({
    "Active.md": [
      "[[note]] [[folder/Note#big idea]] [x](folder/Note.md#Setup%20part%201)",
      "[[Note#A#B]] [[Note#^blk1]] [[Note#re run]] ![[img.png]]",
      "[[paper.pdf#page=3]] [[folder/Sub/New.md#h]] [[Note#]]",
    ].join("\n"),
    "folder/Note.md":
      "## **Big** idea\n\n## Setup: part 1.\n\n# A\n\n## B\n\nPara ^Blk1\n\n## Re-run\n",
    "assets/img.png": "",
    "paper.pdf": "",
  });
  assert.deepEqual(shown, [
    ["link", "note", "folder"],
    ["text-size", "**Big** idea", "folder/Note"],
    ["text-size", "Setup: part 1.", "folder/Note.md"],
    ["text-size", "B", "Note"],
    ["list-unordered", "Blk1", "Note"],
    ["question", "#re run", "Note"],
    ["link", "img.png", "assets"],
    ["link", "paper.pdf", "p. 3"],
    ["new-file", "folder/Sub/New", undefined],
    ["question", "#", "Note"],
  ]);
  assert.deepEqual(
    rows.map((row) => row.tooltip),
    [
      "folder/Note.md",
      "folder/Note.md#big idea",
      "folder/Note.md#Setup part 1",
      "folder/Note.md#A#B",
      "folder/Note.md#^blk1",
      "folder/Note.md#re run\nNot found in this note",
      "assets/img.png",
      "paper.pdf#page=3",
      "folder/Sub/New\nNot created yet",
      "folder/Note.md#\nNot found in this note",
    ],
  );
  const note = uriOf("folder/Note.md");
  assert.deepEqual(
    rows.slice(0, 2).map((row) => [row.command, row.resourceUri]),
    [
      [{ id: OPEN_COMMAND, args: [note] }, note],
      [{ id: OPEN_COMMAND, args: [note, "big idea"] }, note],
    ],
  );
  assert.deepEqual(rows[7]!.command?.args, [uriOf("paper.pdf"), "page=3"]);
  assert.deepEqual(rows[8]!.command, {
    id: CREATE_COMMAND,
    args: [uriOf("Active.md"), "folder/Sub/New"],
  });
  assert.equal(rows[8]!.resourceUri, undefined);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
});

test("a link to a page of a PDF is found, and says which page and passage", async () => {
  const notes = {
    "Active.md": [
      "[[paper.pdf#page=3]] ![[paper.pdf#page=4]]",
      "[p](papers/a.pdf#page=5&:~:text=a%2Cb%20c) [[paper.pdf#:~:text=alone]]",
      "[[paper.pdf#height=400]] [[scan.PDF#page=3]]",
    ].join("\n"),
    "paper.pdf": "",
    "papers/a.pdf": "",
    "scan.PDF": "",
  };
  const { rows, shown } = await links(notes);
  assert.deepEqual(shown, [
    ["link", "paper.pdf", "p. 3"],
    ["link", "paper.pdf", "p. 4"],
    ["link", "papers/a.pdf", "p. 5 · “a,b c”"],
    // VSCodian PDF goes to a passage only on a named page.
    ["question", "#:~:text=alone", "paper.pdf"],
    ["question", "#height=400", "paper.pdf"],
    ["link", "scan.PDF", "p. 3"],
  ]);
  assert.equal(rows[0]!.tooltip, "paper.pdf#page=3");
  assert.equal(rows[0]!.resourceUri, uriOf("paper.pdf"));
  // As a click on the link does: decoded, `%2C` would end the quoted passage.
  assert.deepEqual(rows[2]!.command?.args, [
    uriOf("papers/a.pdf"),
    "page=5&:~:text=a%2Cb%20c",
  ]);
  // Without VSCodian PDF nothing says what the part names.
  const unread = new OutgoingLinksTree(memoryVaults(notes).vaults);
  await unread.setNote(uriOf("Active.md"));
  const [first] = await unread.children(unread.roots()[0]!);
  assert.deepEqual(
    [first!.icon, first!.label, first!.description],
    ["question", "#page=3", "paper.pdf"],
  );
});

test("the Unlinked mentions header counts the mentions once they are found", async () => {
  const { vaults } = memoryVaults({
    "Active.md": "beta, then alpha, then beta",
    "Alpha.md": "",
    "Beta.md": "",
    "Other.md": "nothing to find",
  });
  const tree = new OutgoingLinksTree(vaults);
  let counted = 0;
  tree.onUnlinkedCounted = () => counted++;
  await tree.setNote(uriOf("Active.md"));
  const header = () => tree.roots()[1]!;
  assert.equal(header().description, undefined);
  await tree.children(header());
  assert.equal(header().description, "3");
  // A redraw reads the kept result, so telling the view again would loop.
  await tree.children(header());
  assert.equal(counted, 1);
  await tree.setNote(uriOf("Other.md"));
  assert.equal(header().description, undefined);
  await tree.children(header());
  assert.equal(header().description, "0");

  // A search the view has left says nothing about the next note.
  await tree.setNote(uriOf("Active.md"));
  const left = tree.children(header());
  await tree.setNote(uriOf("Other.md"));
  await left;
  assert.equal(header().description, undefined);
  assert.equal(counted, 2);

  // Nor does one started while the next note is looked up.
  await tree.setNote(uriOf("Other.md"));
  const next = tree.setNote(uriOf("Active.md"));
  const during = tree.children(header());
  await Promise.all([next, during]);
  await tree.children(header());
  assert.equal(header().description, "3");
});

test("links to the note itself are listed, without a second line when no name is written", async () => {
  const { shown } = await links({
    "Active.md":
      "# Top\n\n[[#Top]] [[Active#Top]] [t](#Top) [[Active]] [[#^id]]\n\nPara ^id\n",
  });
  assert.deepEqual(shown, [
    ["text-size", "Top", undefined],
    ["link", "Active", undefined],
    ["list-unordered", "id", undefined],
  ]);
  const named = await links({
    "Active.md": "# Top\n\n[[Active#Top]] [[#Top]]",
  });
  assert.deepEqual(named.shown, [["text-size", "Top", "Active"]]);
});

test("URLs, autolinks, reference links and destinations that do not decode are not listed", async () => {
  const { labels } = await links({
    "Active.md": [
      "[t](https://a.example) [t](mailto:a@b.example) <https://x.example>",
      "<a@b.example> [r][ref] [bad](100%.md)",
      "[u](My%20Note.md) [v](a%23b.md) [w](www.example.com)",
      "",
      "[ref]: Note.md",
    ].join("\n"),
  });
  assert.deepEqual(labels, ["My Note", "a#b", "www.example.com"]);
});

test("a CRLF note with Chinese and emoji names lists its links the same", async () => {
  const { shown } = await links({
    "Active.md": '---\r\nup: "[[中文]]"\r\n---\r\n[[📄 Notes#标题]]\r\n',
    "📄 Notes.md": "## 标题\r\n",
  });
  assert.deepEqual(shown, [
    ["new-file", "中文", undefined],
    ["text-size", "标题", "📄 Notes"],
  ]);
});

test("the other sort orders sort the same rows by the file, keeping one file's rows in note order", async () => {
  const notes = {
    "Active.md": "[[b#Two]] [[c]] [[b]] [[a]]",
    "b.md": "## Two",
    "c.md": "",
  };
  const labels = async (order: OutgoingSortOrder) =>
    (await links(notes, order)).labels;
  assert.deepEqual(await labels("document"), ["Two", "c", "b", "a"]);
  assert.deepEqual(await labels("alphabetical"), ["a", "Two", "b", "c"]);
  assert.deepEqual(await labels("alphabeticalReverse"), ["c", "Two", "b", "a"]);
});

test("in the order of the note, mentioned notes follow where each name first appears", async () => {
  const notes = {
    "Active.md": "beta, then alpha, then beta",
    "Alpha.md": "",
    "Beta.md": "",
  };
  const mentioned = async (order: OutgoingSortOrder) => {
    const { vaults } = memoryVaults(notes);
    const tree = new OutgoingLinksTree(vaults, () => order);
    await tree.setNote(uriOf("Active.md"));
    const [, unlinked] = tree.roots();
    return (await tree.children(unlinked!)).map((row) => row.label);
  };
  assert.deepEqual(await mentioned("document"), ["Beta", "Alpha"]);
  assert.deepEqual(await mentioned("alphabetical"), ["Alpha", "Beta"]);
});

test("rows asked for while the next note is looked up are not kept for it", async () => {
  const { vaults } = memoryVaults({
    "A.md": "[[From A]]",
    "B.md": "[[From B]]",
  });
  const tree = new OutgoingLinksTree(vaults);
  await tree.setNote(uriOf("A.md"));
  const next = tree.setNote(uriOf("B.md"));
  tree.roots();
  await next;
  const [header] = tree.roots();
  assert.deepEqual(
    (await tree.children(header!)).map((row) => row.label),
    ["From B"],
  );
});

test("a click on a row opens the file at the heading, block or page it names", async () => {
  const { vaults, opened } = memoryVaults({
    "Active.md":
      "[[Note]] [[Note#Big idea]] [[Note#^blk]] [[paper.pdf#page=3]]",
    "Note.md": "## Big idea\n\nPara ^blk\n",
    "paper.pdf": "",
  });
  const fake = fakeViews();
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(outgoingLinksHost);
  await root.settled();
  const tree = new OutgoingLinksTree(vaults);
  await tree.setNote(uriOf("Active.md"));

  for (const row of await tree.children(tree.roots()[0]!)) {
    await fake.commands.get(row.command!.id)!(...row.command!.args!);
  }

  assert.deepEqual(opened, [
    { uri: uriOf("Note.md") },
    { uri: uriOf("Note.md"), fragment: "Big idea" },
    { uri: uriOf("Note.md"), fragment: "^blk" },
    { uri: uriOf("paper.pdf"), fragment: "page=3" },
  ]);
  await root.dispose();
});
