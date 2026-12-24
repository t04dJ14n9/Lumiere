/**
 * Which PDF a note's link names must be the PDF the Markdown editor opens
 * for the same link (packages/markdown navigation): `./`, `../` and a bare
 * name from the note's folder; a leading `/` from the vault root; any other
 * foldered path from the vault root first, else the note's folder.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pdfBacklinkHits } from "../../src/shared/pdf-backlink-index";
import { pdfKeysOfLinkPath } from "../../src/shared/pdf-backlink-key";

const NOTE = "notes/sub/n.md";

test("./, ../ and a bare name are relative to the note's folder only", () => {
  assert.deepEqual(pdfKeysOfLinkPath("./a.pdf", NOTE), {
    pdfKey: "notes/sub/a.pdf",
  });
  assert.deepEqual(pdfKeysOfLinkPath("../a.pdf", NOTE), {
    pdfKey: "notes/a.pdf",
  });
  assert.deepEqual(pdfKeysOfLinkPath("a.pdf", NOTE), {
    pdfKey: "notes/sub/a.pdf",
  });
  assert.deepEqual(pdfKeysOfLinkPath("./papers/../a.pdf", NOTE), {
    pdfKey: "notes/sub/a.pdf",
  });
  assert.deepEqual(pdfKeysOfLinkPath("a.pdf", "n.md"), { pdfKey: "a.pdf" });
});

test("a leading / is the vault root, and an absolute path also names a PDF outside the workspace", () => {
  assert.deepEqual(pdfKeysOfLinkPath("/papers/a.pdf", NOTE), {
    pdfKey: "papers/a.pdf",
    externalKey: "/papers/a.pdf",
  });
});

test("any other foldered path is the vault root first, else the note's folder", () => {
  assert.deepEqual(pdfKeysOfLinkPath("papers/a.pdf", NOTE), {
    pdfKey: "papers/a.pdf",
    fallbackKey: "notes/sub/papers/a.pdf",
  });
  assert.deepEqual(
    pdfKeysOfLinkPath("papers/a.pdf", "n.md"),
    { pdfKey: "papers/a.pdf" },
    "a note at the vault root has no other reading",
  );
  assert.deepEqual(pdfKeysOfLinkPath("papers/my%20a.pdf", NOTE), {
    pdfKey: "papers/my a.pdf",
    fallbackKey: "notes/sub/papers/my a.pdf",
  });
  assert.deepEqual(pdfKeysOfLinkPath("C:/Users/me/a.pdf", NOTE), {
    pdfKey: "C:/Users/me/a.pdf",
    fallbackKey: "notes/sub/C:/Users/me/a.pdf",
    externalKey: "C:/Users/me/a.pdf",
  });
});

test("a path that climbs out of the vault names no PDF, as the editor refuses it", () => {
  assert.equal(pdfKeysOfLinkPath("../../../a.pdf", NOTE), undefined);
  assert.equal(pdfKeysOfLinkPath("papers/../../a.pdf", NOTE), undefined);
  assert.equal(pdfKeysOfLinkPath("../a.pdf", "n.md"), undefined);
});

test("a file URL names the PDF by its path", () => {
  assert.deepEqual(pdfKeysOfLinkPath("file:///Users/me/a%20b.pdf", NOTE), {
    pdfKey: "Users/me/a b.pdf",
    externalKey: "/Users/me/a b.pdf",
  });
});

/** A note of the vault and the destinations it links to. */
function note(notePath: string, ...targets: string[]) {
  const links = targets.map((target, linkOffset) => ({ target, linkOffset }));
  return { noteUri: notePath, notePath, links };
}

/** The vault holds `files`; `asked` records which of them a hit asked about. */
function vault(files: string[] = []) {
  const asked: string[] = [];
  return {
    asked,
    hasFile: (path: string) => {
      asked.push(path);
      return files.includes(path);
    },
  };
}

test("a foldered link opens at the vault root when that file exists, else beside the note", () => {
  const notes = [note(NOTE, "papers/a.pdf#page=3")];
  const both = vault(["papers/a.pdf", "notes/sub/papers/a.pdf"]);
  const inVault = (path: string) => ({ folder: "A", path });
  const root = pdfBacklinkHits(inVault("papers/a.pdf"), notes, both.hasFile);
  assert.equal(root.length, 1);
  assert.deepEqual(both.asked, [], "the root reading needs no lookup");
  const beside = pdfBacklinkHits(
    inVault("notes/sub/papers/a.pdf"),
    notes,
    both.hasFile,
  );
  assert.deepEqual(beside, [], "the vault-root file wins, as when clicked");
  assert.deepEqual(both.asked, ["papers/a.pdf"]);

  const [hit] = pdfBacklinkHits(
    inVault("notes/sub/papers/a.pdf"),
    notes,
    vault().hasFile,
  );
  assert.equal(hit?.pdfKey, "notes/sub/papers/a.pdf", "keyed as this PDF");
  assert.equal(hit?.page, 3);
});

test("a ./ link needs no lookup for a vault-root file", () => {
  const files = vault();
  const hits = pdfBacklinkHits(
    { folder: "A", path: "notes/sub/b.pdf" },
    [note(NOTE, "./b.pdf#page=1")],
    files.hasFile,
  );
  assert.equal(hits.length, 1);
  assert.deepEqual(files.asked, []);
});

test("a PDF outside every workspace folder is found by its absolute path alone", () => {
  const outside = { folder: "", path: "/Users/me/outside.pdf" };
  const [hit, ...rest] = pdfBacklinkHits(
    outside,
    [note(NOTE, "/Users/me/outside.pdf#page=2", "outside.pdf#page=3")],
    vault().hasFile,
  );
  assert.equal(hit?.pdfKey, "/Users/me/outside.pdf");
  assert.equal(hit?.page, 2);
  assert.deepEqual(rest, []);
  const drive = { folder: "", path: "C:/Users/me/a.pdf" };
  assert.equal(
    pdfBacklinkHits(
      drive,
      [note("n.md", "file:///C:/Users/me/a.pdf#page=1")],
      vault().hasFile,
    ).length,
    1,
  );
});

test("the open PDF's own path is never decoded when it is looked up", () => {
  const notes = [note("n.md", "a%2520b.pdf#page=1")];
  const on = (path: string) =>
    pdfBacklinkHits({ folder: "A", path }, notes, vault().hasFile).length;
  assert.equal(on("a%20b.pdf"), 1);
  assert.equal(on("a b.pdf"), 0);
});
