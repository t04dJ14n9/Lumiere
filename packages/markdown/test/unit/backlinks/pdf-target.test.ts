import test from "node:test";
import assert from "node:assert/strict";
import {
  BacklinksTree,
  OPEN_COMMAND,
} from "../../../src/plugins/backlinks/tree";
import { NoteResources } from "../../../src/plugins/resources/note-resources";
import type { Vaults } from "../../../src/plugins/vault/api";
import type { PdfLinkFragments } from "../../../src/shared/pdf-link-fragments";
import { memoryVaults, render, ROOT, uriOf } from "../views/fakes";

/**
 * VSCodian PDF's reader, as the extension provides it, here a table of what it
 * answers: a fragment it does not know names nothing. The reader itself is
 * tested where both products are present (test/unit/pdf-backlinks-view.test.ts).
 */
const reads: Record<string, { page?: number; quote?: string }> = {
  "page=3": { page: 3 },
  "page=2": { page: 2 },
  "page=5": { page: 5 },
  "page=7": { page: 7 },
  "page=4": { page: 4 },
  "page=1": { page: 1 },
  "page=3:~:text=Scaled%20dot%2Dproduct%2C%20attention": {
    page: 3,
    quote: "Scaled dot-product, attention",
  },
  "page=8:~:text=from%20here,to%20there": {
    page: 8,
    quote: "from here … to there",
  },
};
const fragments: PdfLinkFragments = {
  read: (fragment) => reads[fragment] ?? {},
};

const open = (tree: BacklinksTree, path: string) =>
  tree.setTarget(uriOf(path), "pdf");

/** The notes the view lists for the PDF, by path, with the count on each row. */
async function listed(tree: BacklinksTree): Promise<string[]> {
  const [linked] = await tree.roots();
  const rows = linked ? await tree.children(linked) : [];
  return rows.map(
    (row) =>
      `${row.resourceUri!.slice(uriOf("").length)}:${row.description!.split(" ").at(-1)}`,
  );
}

test("a PDF lists the notes that link to it, each link with its page and passage", async () => {
  const { vaults } = memoryVaults({
    "papers/a.pdf": "",
    "N1.md": [
      "[p. 3](papers/a.pdf#page=3:~:text=Scaled%20dot%2Dproduct%2C%20attention) and ![[papers/a.pdf#page=2]]",
      "[start](papers/a.pdf#page=8:~:text=from%20here,to%20there)",
    ].join("\n"),
    "N2.md": "[[a.pdf]] and [[a.pdf#page=7|seven]]",
    "N3.md": "No link here, only papers/a.pdf as words.",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "papers/a.pdf");
  assert.equal(tree.linkedCount(), 2);
  assert.deepEqual(await render(tree), [
    [
      "Linked mentions (2)",
      [
        [
          "N1 (3)",
          [
            "p. 2 ([p. 3](papers/a.pdf#page=3:~:text=Scaled%20dot%2Dproduct%2C%20attention) and ![[papers/a.pdf#page=2]])",
            "p. 3 · “Scaled dot-product, attention” ([p. 3](papers/a.pdf#page=3:~:text=Scaled%20dot%2Dproduct%2C%20attention) and ![[papers/a.pdf#page=2]])",
            "p. 8 · “from here … to there” ([start](papers/a.pdf#page=8:~:text=from%20here,to%20there))",
          ],
        ],
        [
          "N2 (2)",
          [
            "[[a.pdf]] and [[a.pdf#page=7|seven]]",
            "p. 7 ([[a.pdf]] and [[a.pdf#page=7|seven]])",
          ],
        ],
      ],
    ],
  ]);
});

test("a link names no page, no passage, or both: its row says what the link says", async () => {
  const { vaults } = memoryVaults({
    "a.pdf": "",
    "N.md":
      "[[a.pdf]]\n[[a.pdf#page=0]]\n[[a.pdf#height=300]]\n[[a.pdf#page=4]]",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "a.pdf");
  assert.deepEqual(await render(tree), [
    [
      "Linked mentions (1)",
      [
        [
          "N (4)",
          [
            "[[a.pdf]]",
            "[[a.pdf#page=0]]",
            "[[a.pdf#height=300]]",
            "p. 4 ([[a.pdf#page=4]])",
          ],
        ],
      ],
    ],
  ]);
});

test("a passage is shortened to its first 60 characters", async () => {
  const quote = "word ".repeat(20).trim();
  const { vaults } = memoryVaults({
    "a.pdf": "",
    "N.md": "[x](a.pdf#page=1:~:text=long)",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, {
    read: () => ({ page: 1, quote }),
  });
  await open(tree, "a.pdf");
  const [linked] = await tree.roots();
  const [row] = await tree.children(linked!);
  const [line] = await tree.children(row!);
  assert.equal(line!.label, `p. 1 · “${quote.slice(0, 59)}…”`);
  assert.equal(line!.description, "[x](a.pdf#page=1:~:text=long)");
});

test("without VSCodian PDF's reader a PDF's rows name no page", async () => {
  const { vaults } = memoryVaults({
    "a.pdf": "",
    "N.md": "[x](a.pdf#page=3)",
  });
  const tree = new BacklinksTree(vaults);
  await open(tree, "a.pdf");
  assert.deepEqual(await render(tree), [
    ["Linked mentions (1)", [["N (1)", ["[x](a.pdf#page=3)"]]]],
  ]);
});

test("a PDF has no Unlinked mentions, though a note names it", async () => {
  const { vaults } = memoryVaults({
    "a.pdf": "",
    "N.md": "Read a, the paper.",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "a.pdf");
  assert.deepEqual(
    (await tree.roots()).map((node) => node.id),
    ["linked"],
  );
  assert.equal(tree.linkedCount(), 0);
  assert.deepEqual(await render(tree), [["Linked mentions (0)", []]]);
});

test("a PDF outside every vault has no backlinks", async () => {
  const { vaults } = memoryVaults({ "a.pdf": "", "N.md": "[[a.pdf]]" });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await tree.setTarget("file:///elsewhere/a.pdf", "pdf");
  assert.equal(tree.hasTarget, false);
  assert.equal(tree.linkedCount(), 0);
  assert.deepEqual(await tree.roots(), []);
});

test("a row opens its note at the link, with the lines around it when asked", async () => {
  const text = "before\n[p. 5](a.pdf#page=5)\nafter";
  const { vaults } = memoryVaults({ "a.pdf": "", "N.md": text });
  const tree = new BacklinksTree(vaults, undefined, () => true, fragments);
  await open(tree, "a.pdf");
  const [linked] = await tree.roots();
  const [note] = await tree.children(linked!);
  const rows = await tree.children(note!);
  assert.deepEqual(
    rows.map((row) => [row.label, row.description]),
    [
      ["before", undefined],
      ["p. 5", "[p. 5](a.pdf#page=5)"],
      ["after", undefined],
    ],
  );
  assert.deepEqual(rows[1]!.command, {
    id: OPEN_COMMAND,
    args: [uriOf("N.md"), text.indexOf("[p. 5]"), `${uriOf("a.pdf")}#page=5`],
  });
});

test("the notes follow the sort order", async () => {
  const { vaults } = memoryVaults({
    "a.pdf": "",
    "Note 2.md": "[[a.pdf]]",
    "Note 10.md": "[[a.pdf]]",
    "Alpha.md": "[[a.pdf]]",
  });
  const order = async (sort: "alphabetical" | "alphabeticalReverse") => {
    const tree = new BacklinksTree(vaults, () => sort, undefined, fragments);
    await open(tree, "a.pdf");
    return (await render(tree, 1)).flatMap(
      (root) => (root as [string, string[]])[1],
    );
  };
  assert.deepEqual(await order("alphabetical"), [
    "Alpha (1)",
    "Note 2 (1)",
    "Note 10 (1)",
  ]);
  assert.deepEqual(await order("alphabeticalReverse"), [
    "Note 10 (1)",
    "Note 2 (1)",
    "Alpha (1)",
  ]);
});

// What a click on each link opens, from the editor's rule: a bare name is the
// note's neighbour, then the vault root's file; a path with folders starts at
// the vault root, then at the note's folder; `./` and `../` start at the
// note's folder, and a `..` above the vault root is dropped, as in Obsidian
// 1.15.1 (`far/off.md`); a leading `/` is the vault root. When those hold
// nothing, a click opens the file the vault finds by the name.
test("a Markdown link counts when a click on it opens the PDF", async () => {
  const links: Record<string, string> = {
    "papers/beside.md": "[x](./a.pdf)",
    "papers/bare.md": "[x](a.pdf)",
    "root-folder.md": "[x](papers/a.pdf)",
    "root-slash.md": "[x](/papers/a.pdf)",
    "notes/up.md": "[x](../papers/a.pdf)",
    "notes/from-root.md": "[x](papers/a.pdf)",
    "notes/page.md": "[x](../papers/a.pdf#page=3)",
    "notes/bare.md": "[x](a.pdf)",
    "root-bare.md": "[x](a.pdf)",
    "notes/own-folder.md": "[x](./papers/a.pdf)",
    "root-wrong-slash.md": "[x](/a.pdf)",
    "notes/wrong-slash.md": "[x](/notes/papers/a.pdf)",
    "far/off.md": "[x](../../papers/a.pdf)",
  };
  const { vaults } = memoryVaults({ "papers/a.pdf": "", ...links });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "papers/a.pdf");
  assert.deepEqual(await listed(tree), [
    "notes/bare.md:1",
    "papers/bare.md:1",
    "papers/beside.md:1",
    "notes/from-root.md:1",
    "far/off.md:1",
    "notes/page.md:1",
    "root-bare.md:1",
    "root-folder.md:1",
    "root-slash.md:1",
    "notes/up.md:1",
  ]);
});

test("a wikilink counts as the vault resolves it, in any form", async () => {
  const { vaults } = memoryVaults({
    "papers/a.pdf": "",
    "N1.md": "[[a.pdf]]",
    "N2.md": "[[papers/a.pdf]]",
    "N3.md": "![[a.pdf#page=2]]",
    "N4.md": "[[a]]",
    "deep/er/N5.md": "[[A.PDF|the paper]]",
    "N6.md": '---\npaper: "[[a.pdf]]"\n---\n',
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "papers/a.pdf");
  assert.deepEqual(await listed(tree), [
    "N1.md:1",
    "N2.md:1",
    "N3.md:1",
    "deep/er/N5.md:1",
    "N6.md:1",
  ]);
});

test("a Markdown link in another letter case counts, as a click finds the file", async () => {
  const { vaults } = memoryVaults({
    "papers/a.pdf": "",
    "papers/exact.md": "[x](./a.pdf)",
    "papers/other-case.md": "[x](./A.pdf) and [[A.pdf]]",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "papers/a.pdf");
  assert.deepEqual(await listed(tree), [
    "papers/exact.md:1",
    "papers/other-case.md:2",
  ]);
});

test("with a PDF of the same name at the root and in a folder, a click picks the one beside the note", async () => {
  const live = memoryVaults({
    "a.pdf": "",
    "notes/a.pdf": "",
    "notes/n.md": "[paper](a.pdf#page=3)",
    "m.md": "[paper](a.pdf)",
    "x/o.md": "[paper](a.pdf) [also](/notes/a.pdf)",
  });
  // The index names the file a click opens, so a bare name beside the note is
  // listed under that note's PDF, not under the root's.
  assert.deepEqual(
    live.index.backlinks("a.pdf").map((link) => link.path),
    ["m.md", "x/o.md"],
  );
  const tree = new BacklinksTree(live.vaults, undefined, undefined, fragments);
  await open(tree, "notes/a.pdf");
  assert.equal(tree.linkedCount(), 2);
  assert.deepEqual(await listed(tree), ["notes/n.md:1", "x/o.md:1"]);
  await open(tree, "a.pdf");
  assert.equal(tree.linkedCount(), 2);
  assert.deepEqual(await listed(tree), ["m.md:1", "x/o.md:1"]);
});

test("with only the root's PDF, a note in a folder reaches it by its bare name", async () => {
  const { vaults } = memoryVaults({
    "a.pdf": "",
    "notes/n.md": "[paper](a.pdf#page=3)",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "a.pdf");
  assert.deepEqual(await listed(tree), ["notes/n.md:1"]);
});

test("a path with `./` that holds nothing is not listed, though a wikilink to the file is", async () => {
  const { vaults } = memoryVaults({
    "other/a.pdf": "",
    "deep/n.md": "[x](./a.pdf) and [[a.pdf]]",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "other/a.pdf");
  assert.deepEqual(await render(tree), [
    ["Linked mentions (1)", [["n (deep  1)", ["[x](./a.pdf) and [[a.pdf]]"]]]],
  ]);
});

test("each workspace folder's vault has its own backlinks", async () => {
  const one = memoryVaults(
    { "papers/a.pdf": "", "n.md": "[[a.pdf]]" },
    "memory:///one",
  );
  const two = memoryVaults(
    { "papers/a.pdf": "", "m.md": "[x](/papers/a.pdf)", "k.md": "[[a.pdf]]" },
    "memory:///two",
  );
  const [first] = one.vaults.all();
  const [second] = two.vaults.all();
  const vaults: Vaults = {
    ...one.vaults,
    locate: async (uri) =>
      uri.startsWith("memory:///one/")
        ? one.vaults.locate(uri)
        : two.vaults.locate(uri),
    text: async (uri) =>
      uri.startsWith("memory:///one/")
        ? one.vaults.text(uri)
        : two.vaults.text(uri),
    all: () => [first!, second!],
  };
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await tree.setTarget("memory:///one/papers/a.pdf", "pdf");
  assert.deepEqual(await render(tree, 1), [["Linked mentions (1)", ["n (1)"]]]);
  await tree.setTarget("memory:///two/papers/a.pdf", "pdf");
  assert.deepEqual(await render(tree, 1), [
    ["Linked mentions (2)", ["k (1)", "m (1)"]],
  ]);
});

/** The vault of `notes`, with the notes read through `vaults.text` recorded and, when asked, held back. */
function reading(notes: Record<string, string>) {
  const live = memoryVaults(notes);
  const reads: string[] = [];
  const held = new Map<string, () => void>();
  const read = live.vaults.text.bind(live.vaults);
  const hold = new Set<string>();
  live.vaults.text = async (uri) => {
    reads.push(uri);
    if (hold.has(uri)) {
      await new Promise<void>((release) => held.set(uri, release));
    }
    return read(uri);
  };
  return { ...live, reads, hold, held };
}

test("a PDF's notes are listed without reading any, and a note is read when its row opens", async () => {
  const live = reading({
    "a.pdf": "",
    "N1.md": "[[a.pdf#page=1]]",
    "N2.md": "[[a.pdf#page=2]]",
  });
  const tree = new BacklinksTree(live.vaults, undefined, undefined, fragments);
  await open(tree, "a.pdf");
  const [linked] = await tree.roots();
  const rows = await tree.children(linked!);
  assert.deepEqual(
    rows.map((row) => [row.label, row.description]),
    [
      ["N1", "1"],
      ["N2", "1"],
    ],
  );
  assert.deepEqual(
    rows.map((row) => row.expanded),
    [false, false],
    "a PDF's rows stay closed: opening one reads its note",
  );
  assert.deepEqual(live.reads, []);
  await tree.children(rows[1]!);
  assert.deepEqual(live.reads, [uriOf("N2.md")]);
  await tree.children(rows[1]!);
  assert.deepEqual(live.reads, [uriOf("N2.md")], "read once while it stands");
  await open(tree, "a.pdf");
  const [again] = await tree.children((await tree.roots())[0]!);
  await tree.children(again!);
  assert.deepEqual(live.reads, [uriOf("N2.md"), uriOf("N1.md")]);
});

test("a read that finishes after another tab came forward fills nothing", async () => {
  const live = reading({
    "a.pdf": "",
    "b.pdf": "",
    "N.md": "[[a.pdf#page=1]] and [[b.pdf#page=2]]",
  });
  const tree = new BacklinksTree(live.vaults, undefined, undefined, fragments);
  await open(tree, "a.pdf");
  const [linked] = await tree.roots();
  const [row] = await tree.children(linked!);
  live.hold.add(uriOf("N.md"));
  const slow = tree.children(row!);
  await open(tree, "b.pdf");
  live.hold.clear();
  live.held.get(uriOf("N.md"))!();
  assert.deepEqual(await slow, [], "the old PDF's lines are dropped");
  const [fresh] = await tree.children((await tree.roots())[0]!);
  assert.deepEqual(
    (await tree.children(fresh!)).map((line) => line.label),
    ["p. 2"],
    "the new PDF shows its own links",
  );
});

test("the tab that came forward last is the one the view follows, however the locating ends", async () => {
  const live = memoryVaults({
    "a.pdf": "",
    "b.pdf": "",
    "N.md": "[[a.pdf]]",
    "M.md": "[[b.pdf]] [[b.pdf]]",
  });
  const locate = live.vaults.locate.bind(live.vaults);
  let release = () => {};
  const vaults: Vaults = {
    ...live.vaults,
    locate: async (uri) => {
      if (uri === uriOf("a.pdf")) {
        await new Promise<void>((resolve) => (release = resolve));
      }
      return locate(uri);
    },
  };
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  const slow = tree.setTarget(uriOf("a.pdf"), "pdf");
  await open(tree, "b.pdf");
  release();
  await slow;
  assert.equal(tree.linkedCount(), 1);
  assert.deepEqual(await render(tree, 1), [["Linked mentions (1)", ["M (2)"]]]);
  const closing = tree.setTarget(undefined);
  await closing;
  assert.equal(tree.hasTarget, false);
});

test("switching from a note to a PDF and back changes what the view lists", async () => {
  const { vaults } = memoryVaults({
    "Target.md": "---\naliases: [Big Map]\n---\n",
    "a.pdf": "",
    "L.md": "[[Target]] and [[a.pdf#page=4]]",
    "U.md": "Target, unlinked.",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await tree.setTarget(uriOf("Target.md"));
  assert.deepEqual(await render(tree, 1), [
    ["Linked mentions (1)", ["L (1)"]],
    ["Unlinked mentions", ["U (1)"]],
  ]);
  await open(tree, "a.pdf");
  assert.equal(tree.targetKind, "pdf");
  assert.deepEqual(await render(tree, 1), [["Linked mentions (1)", ["L (1)"]]]);
  await tree.setTarget(uriOf("Target.md"));
  assert.equal(tree.targetKind, "note");
  assert.deepEqual(await render(tree, 1), [
    ["Linked mentions (1)", ["L (1)"]],
    ["Unlinked mentions", ["U (1)"]],
  ]);
});

test("a Markdown embed and a link to a bare name both count", async () => {
  const { vaults } = memoryVaults({
    "papers/paper.pdf": "",
    "notes/N.md": "![paper](paper.pdf#page=3)",
    "notes/L.md": "[paper](paper.pdf#page=3)",
    "notes/Both.md": "![shown](paper.pdf#page=5) [paper](paper.pdf)",
  });
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "papers/paper.pdf");
  assert.deepEqual(await render(tree), [
    [
      "Linked mentions (3)",
      [
        [
          "Both (notes  2)",
          [
            "![shown](paper.pdf#page=5) [paper](paper.pdf)",
            "p. 5 (![shown](paper.pdf#page=5) [paper](paper.pdf))",
          ],
        ],
        ["L (notes  1)", ["p. 3 ([paper](paper.pdf#page=3))"]],
        ["N (notes  1)", ["p. 3 (![paper](paper.pdf#page=3))"]],
      ],
    ],
  ]);
});

/** The file `note`'s embed of `target` loads, through the embed loader. */
async function loadedBy(
  live: ReturnType<typeof memoryVaults>,
  note: string,
  target: string,
): Promise<string | undefined> {
  const resources = new NoteResources({
    source: uriOf(note),
    vault: live.index,
    host: {
      workspace: {
        // A file, or a folder that holds one, exists.
        stat: async (uri: string) => {
          const exists = live.index
            .files()
            .some((file) => file.uri === uri || file.uri.startsWith(`${uri}/`));
          if (!exists && uri !== ROOT) {
            throw new Error("not found");
          }
          return { mtime: 1, symbolicLink: false };
        },
      },
      hostDocuments: { open: async () => ({ getText: () => "" }) },
    } as never,
    resourceUrl: (uri) => uri,
  });
  try {
    return (await resources.load(target, uriOf(note), "markdown")).source;
  } catch {
    return undefined;
  }
}

test("a Markdown embed is listed under the PDF the embed loader shows, in every layout", async () => {
  const pdfs = ["a.pdf", "notes/a.pdf", "papers/a.pdf", "papers/only.pdf"];
  const embeds: [string, string][] = [
    ["notes/n.md", "a.pdf"],
    ["m.md", "a.pdf"],
    ["deep/er/n.md", "a.pdf"],
    ["notes/n.md", "./a.pdf"],
    ["notes/n.md", "../a.pdf"],
    ["notes/n.md", "/a.pdf"],
    ["notes/n.md", "papers/a.pdf"],
    ["m.md", "papers/a.pdf#page=2"],
    ["notes/n.md", "only.pdf#page=4"],
    ["deep/n.md", "missing.pdf"],
  ];
  const notes = Object.fromEntries(
    embeds.map(([note, target], at) => [
      note.replace(".md", `-${at}.md`),
      `![x](${target})`,
    ]),
  );
  const live = memoryVaults({
    ...Object.fromEntries(pdfs.map((pdf) => [pdf, ""])),
    ...notes,
  });
  const tree = new BacklinksTree(live.vaults, undefined, undefined, fragments);
  for (const [at, [note, target]] of embeds.entries()) {
    const path = note.replace(".md", `-${at}.md`);
    const loaded = await loadedBy(live, path, target);
    for (const pdf of pdfs) {
      await open(tree, pdf);
      const isListed = (await listed(tree)).includes(`${path}:1`);
      assert.equal(
        isListed,
        loaded === uriOf(pdf),
        `${path} embeds ${target}, shown from ${loaded}, listed under ${pdf}: ${isListed}`,
      );
    }
  }
});

test("an expansion that ends after a switch to a PDF returns nothing", async () => {
  const live = reading({
    "Target.md": "# Target",
    "a.pdf": "",
    "L.md": "[[Target]] and [[a.pdf]]",
  });
  const tree = new BacklinksTree(live.vaults, undefined, undefined, fragments);
  await tree.setTarget(uriOf("Target.md"));
  const [linked] = await tree.roots();
  live.hold.add(uriOf("L.md"));
  const slow = tree.children(linked!);
  await open(tree, "a.pdf");
  live.hold.clear();
  live.held.get(uriOf("L.md"))!();
  assert.deepEqual(await slow, [], "the note's rows are not the PDF's");
  const [fresh] = await tree.roots();
  assert.deepEqual(
    (await tree.children(fresh!)).map((row) => row.label),
    ["L"],
  );
});

test("a bare name a suggestion writes for a PDF in another folder is listed", async () => {
  const { vaults, index } = memoryVaults({
    "papers/paper.pdf": "",
    "notes/n.md": "[paper](paper.pdf#page=2)",
  });
  assert.equal(
    index.markdownPath(index.file("papers/paper.pdf")!, "notes/n.md"),
    "paper.pdf",
  );
  const tree = new BacklinksTree(vaults, undefined, undefined, fragments);
  await open(tree, "papers/paper.pdf");
  assert.deepEqual(await listed(tree), ["notes/n.md:1"]);
});
