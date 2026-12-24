import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { pdfVaults } from "../../src/pdf-vaults";
import { vaultsHost } from "../../packages/markdown/src/plugins/vault/host";
import {
  MemoryFileSystem,
  memorySystem,
} from "../../packages/markdown/test/unit/vault/memory-fs";
import {
  outsidePdfHits,
  pdfBacklinkHits,
} from "../../packages/pdf/src/shared/pdf-backlink-index";

const BASE = "memory:///vault";

async function workspace(
  files: Record<string, string>,
  markers: string[] = [],
) {
  const fs = new MemoryFileSystem(files);
  const system = memorySystem(fs, markers);
  const root = createRoot();
  root.provide("vaultSystem", system.value);
  root.plugin(vaultsHost);
  await root.settled();
  return {
    fs,
    system,
    root,
    vaults: root.service("vaults")!,
    bridge: pdfVaults(root),
  };
}

type Bridge = ReturnType<typeof pdfVaults>;

/** The notes and pages the overlays of the workspace's `path` show. */
async function cited(bridge: Bridge, path: string) {
  const links = await bridge.linksTo(`${BASE}/${path}`);
  assert.ok(links.path);
  return pdfBacklinkHits(links.path, links.notes).map((hit) => [
    hit.noteUri.slice(BASE.length + 1),
    hit.page,
  ]);
}

test("asking starts the PDF's vault and answers once it is built, from the parsed links", async () => {
  const { fs, root, vaults, bridge } = await workspace(
    {
      "sub/n.md":
        "See\r\n![a](/p.pdf#page=1) [b](p.pdf#page=2) [[p.pdf#page=3]]\n`[code](p.pdf#page=4)`",
      "sub/p.pdf": "",
      "sub/other.pdf": "",
    },
    [`${BASE}/sub/.obsidian`],
  );
  let open!: () => void;
  fs.gate = new Promise<void>((resolve) => (open = resolve));
  assert.equal(vaults.all().length, 0);
  let answered = false;
  const answer = bridge.linksTo(`${BASE}/sub/p.pdf`);
  void answer.then(() => (answered = true));
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(vaults.all().length, 1, "the vault exists while it is built");
  assert.equal(answered, false, "a vault still being built answers nothing");
  open();
  const { path, notes } = await answer;
  assert.equal(path, "p.pdf");
  assert.deepEqual(notes, [
    {
      noteUri: `${BASE}/sub/n.md`,
      notePath: "n.md",
      links: [
        { target: "/p.pdf#page=1", linkOffset: 6 },
        { target: "p.pdf#page=2", linkOffset: 25 },
        { target: "p.pdf#page=3", linkOffset: 43 },
      ],
    },
  ]);
  const reads = fs.reads;
  assert.deepEqual((await bridge.linksTo(`${BASE}/sub/other.pdf`)).notes, []);
  assert.deepEqual(await cited(bridge, "sub/p.pdf"), [
    ["sub/n.md", 1],
    ["sub/n.md", 2],
    ["sub/n.md", 3],
  ]);
  assert.equal(fs.reads, reads, "no note is read again for an answer");
  await root.dispose();
});

test("a Markdown link that is a property's value is one of the PDF's links, at its own offset", async () => {
  const { root, bridge } = await workspace({
    "n.md": '---\nsource: "[p](p.pdf#page=2)"\n---\n[b](p.pdf#page=3)',
    "p.pdf": "",
  });
  const { notes } = await bridge.linksTo(`${BASE}/p.pdf`);
  assert.deepEqual(notes[0]!.links, [
    { target: "p.pdf#page=2", linkOffset: 13 },
    { target: "p.pdf#page=3", linkOffset: 36 },
  ]);
  await root.dispose();
});

test("a wikilink or embed names a PDF by its name from any folder, an autolink does not", async () => {
  const { root, bridge } = await workspace({
    "notes/n.md":
      "[[p.pdf#page=1|see]] ![[papers/p.pdf#page=2]] <https://x.org/p.pdf#page=3>",
    "papers/p.pdf": "",
  });
  const { notes } = await bridge.linksTo(`${BASE}/papers/p.pdf`);
  assert.deepEqual(notes[0]!.links, [
    { target: "p.pdf#page=1", linkOffset: 0 },
    { target: "papers/p.pdf#page=2", linkOffset: 22 },
  ]);
  await root.dispose();
});

test("a link typed in an open note counts before it is saved, and the change is announced", async () => {
  const { system, root, vaults, bridge } = await workspace({
    "n.md": "[x](p.pdf#page=1)",
    "p.pdf": "",
  });
  assert.deepEqual(await cited(bridge, "p.pdf"), [["n.md", 1]]);
  let changes = 0;
  const stop = bridge.onChange(() => {
    changes++;
  });
  system.type(`${BASE}/n.md`, "typed [x](p.pdf#page=4)");
  await (await vaults.forWorkspace())!.settled(true);
  assert.ok(changes > 0);
  assert.deepEqual(await cited(bridge, "p.pdf"), [["n.md", 4]]);
  await stop();
  const before = changes;
  root.emit("vault/resolved", BASE);
  assert.equal(changes, before);
  await root.dispose();
});

test("a PDF in a hidden folder or node_modules has no link to it", async () => {
  const { root, bridge } = await workspace({
    "n.md":
      "[a](.raw/p.pdf#page=1) [b](/node_modules/p.pdf#page=2) [c](p.pdf#page=3)",
    ".raw/p.pdf": "",
    "node_modules/p.pdf": "",
    "p.pdf": "",
  });
  assert.deepEqual(await cited(bridge, ".raw/p.pdf"), []);
  assert.deepEqual(await cited(bridge, "node_modules/p.pdf"), []);
  assert.deepEqual(await cited(bridge, "p.pdf"), [["n.md", 3]]);
  await root.dispose();
});

test("the nearest vault owns a PDF, and a note's own vault decides what its link means", async () => {
  const { root, bridge } = await workspace(
    {
      "v/child/notes/n.md": "[x](/p.pdf#page=2)",
      "v/n.md": "[x](/p.pdf#page=3) [y](child/p.pdf#page=5)",
      "n.md": "[x](/p.pdf#page=4)",
      "p.pdf": "",
      "v/p.pdf": "",
      "v/child/p.pdf": "",
    },
    [`${BASE}/v/.obsidian`, `${BASE}/v/child/.obsidian`],
  );
  assert.deepEqual(await cited(bridge, "p.pdf"), [["n.md", 4]]);
  // The outer vault also indexes the child's note, whose `/` is the child.
  assert.deepEqual(await cited(bridge, "v/p.pdf"), [["v/n.md", 3]]);
  assert.deepEqual(await cited(bridge, "v/child/p.pdf"), [
    ["v/child/notes/n.md", 2],
  ]);
  await root.dispose();
});

test("in a multi-root workspace a note's link reaches only its own folder's PDF", async () => {
  const { system, root, bridge } = await workspace({
    "A/notes/n.md": "[x](papers/a.pdf#page=1)",
    "B/notes/n.md": "[y](papers/a.pdf#page=2)",
    "A/papers/a.pdf": "",
    "B/papers/a.pdf": "",
  });
  system.value.workspaceFolder = (uri) =>
    [`${BASE}/A`, `${BASE}/B`].find((folder) => uri.startsWith(`${folder}/`));
  assert.deepEqual(await cited(bridge, "A/papers/a.pdf"), [
    ["A/notes/n.md", 1],
  ]);
  assert.deepEqual(await cited(bridge, "B/papers/a.pdf"), [
    ["B/notes/n.md", 2],
  ]);
  await root.dispose();
});

test("a foldered link reaches the vault-root PDF, and the note's folder only without one", async () => {
  const note = { "notes/n.md": "[x](papers/a.pdf#page=3)" };
  const both = await workspace({
    ...note,
    "papers/a.pdf": "",
    "notes/papers/a.pdf": "",
  });
  assert.deepEqual(await cited(both.bridge, "papers/a.pdf"), [
    ["notes/n.md", 3],
  ]);
  assert.deepEqual(await cited(both.bridge, "notes/papers/a.pdf"), []);
  await both.root.dispose();

  const beside = await workspace({ ...note, "notes/papers/a.pdf": "" });
  assert.deepEqual(await cited(beside.bridge, "notes/papers/a.pdf"), [
    ["notes/n.md", 3],
  ]);
  await beside.root.dispose();
});

test("a bare name is the PDF beside the note, else the root's, else the one a click opens elsewhere", async () => {
  const note = { "notes/n.md": "[x](A.pdf#page=2) [y](./a.pdf#page=9)" };
  const on = async (pdfs: string[]) => {
    const { root, bridge } = await workspace({
      ...note,
      ...Object.fromEntries(pdfs.map((path) => [path, ""])),
    });
    const shown: string[] = [];
    for (const path of pdfs) {
      const pages = (await cited(bridge, path)).map(([, page]) => page);
      shown.push(`${path}: ${pages.join()}`);
    }
    await root.dispose();
    return shown;
  };
  assert.deepEqual(await on(["notes/a.pdf", "a.pdf", "papers/a.pdf"]), [
    "notes/a.pdf: 2,9",
    "a.pdf: ",
    "papers/a.pdf: ",
  ]);
  assert.deepEqual(await on(["a.pdf", "papers/a.pdf"]), [
    "a.pdf: 2",
    "papers/a.pdf: ",
  ]);
  assert.deepEqual(await on(["papers/a.pdf"]), ["papers/a.pdf: 2"]);
});

test("a PDF outside the workspace is linked from the open vaults' parsed links, reading nothing", async () => {
  const { fs, root, vaults, bridge } = await workspace({
    "notes/n.md": "[x](/Users/me/a%20b.pdf#page=2) [z](<a b.pdf#page=9>)",
    "m.md": "![y](file:///Users/me/a%20b.pdf#page=3)",
    "other.md": "[no](/Users/me/other.pdf#page=4) and no PDF",
  });
  const outside = "file:///Users/me/a%20b.pdf";
  const none = await bridge.linksTo(outside);
  assert.deepEqual(none, { notes: [] });
  assert.equal(vaults.all().length, 0, "it starts no vault");
  await (await vaults.forWorkspace())!.settled();
  const reads = fs.reads;
  const { path, notes } = await bridge.linksTo(outside);
  assert.equal(path, undefined);
  assert.equal(fs.reads, reads);
  const hits = outsidePdfHits("/Users/me/a b.pdf", notes);
  assert.deepEqual(
    hits.map((hit) => [hit.noteUri.slice(BASE.length + 1), hit.page]).sort(),
    [
      ["m.md", 3],
      ["notes/n.md", 2],
    ],
  );
  await root.dispose();
});

test("a PDF outside the workspace waits for an open vault being built, and a note of two vaults counts once", async () => {
  const { fs, root, vaults, bridge } = await workspace(
    {
      "n.md": "[x](/Users/me/a.pdf#page=1)",
      "v/n.md": "[x](/Users/me/a.pdf#page=2)",
    },
    [`${BASE}/v/.obsidian`],
  );
  await (await vaults.forWorkspace())!.settled();
  let open!: () => void;
  fs.gate = new Promise<void>((resolve) => (open = resolve));
  await vaults.forDocument(`${BASE}/v/n.md`);
  assert.equal(vaults.all().length, 2);
  let answered = false;
  const answer = bridge.linksTo("file:///Users/me/a.pdf");
  void answer.then(() => (answered = true));
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(answered, false);
  open();
  assert.deepEqual((await answer).notes.map((note) => note.noteUri).sort(), [
    `${BASE}/n.md`,
    `${BASE}/v/n.md`,
  ]);
  await root.dispose();
});
