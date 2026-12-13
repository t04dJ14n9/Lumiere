import test from "node:test";
import assert from "node:assert/strict";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

function vault(paths: string[]) {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles(
    paths.map((path) => ({
      uri: `file:///vault/${encodeURI(path)}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  return index;
}

/**
 * A Markdown link opens the file a click opens: the first of the places
 * `linkLocation` tries that exists (the sibling of a bare name before the
 * vault root's file, the vault root before the source folder for a foldered
 * path). The index must name that file too, so that a backlink, a rename and
 * a deletion all agree with the click.
 */
const cases: [string, string, string[], string | undefined][] = [
  [
    "a bare name prefers the sibling over the vault root",
    "p.pdf",
    ["p.pdf", "notes/p.pdf", "notes/A.md"],
    "notes/p.pdf",
  ],
  [
    "a bare name with no sibling is the vault root's file",
    "p.pdf",
    ["p.pdf", "notes/A.md"],
    "p.pdf",
  ],
  [
    "a rooted link names only the vault root, never the sibling",
    "/p.pdf",
    ["notes/p.pdf", "notes/A.md"],
    undefined,
  ],
  [
    "a rooted link finds the vault root's file beside a sibling",
    "/p.pdf",
    ["p.pdf", "notes/p.pdf", "notes/A.md"],
    "p.pdf",
  ],
  [
    "./ names the sibling and ignores the vault root",
    "./p.pdf",
    ["p.pdf", "notes/p.pdf", "notes/A.md"],
    "notes/p.pdf",
  ],
  [
    "../ names the parent folder's file",
    "../p.pdf",
    ["p.pdf", "notes/p.pdf", "notes/deep/A.md"],
    "notes/p.pdf",
  ],
  [
    "a foldered path prefers the vault root over the source folder",
    "sub/p.pdf",
    ["sub/p.pdf", "notes/sub/p.pdf", "notes/A.md"],
    "sub/p.pdf",
  ],
  [
    "a foldered path with no vault root file is the source folder's",
    "sub/p.pdf",
    ["notes/sub/p.pdf", "notes/A.md"],
    "notes/sub/p.pdf",
  ],
  [
    "a percent-decoded name finds the sibling",
    "my file.pdf",
    ["my file.pdf", "notes/my file.pdf", "notes/A.md"],
    "notes/my file.pdf",
  ],
  [
    "an extensionless name finds its sibling note",
    "Note",
    ["Note.md", "notes/Note.md", "notes/A.md"],
    "notes/Note.md",
  ],
];

for (const [description, link, paths, expected] of cases) {
  test(`markdown link: ${description}`, () => {
    const index = vault(paths);
    const source = paths.find((path) => path.endsWith("A.md"))!;
    assert.equal(index.resolveLink(link, source, "markdown")?.path, expected);
  });
}

test("a markdown link's candidates list the click's file first", () => {
  const index = vault(["p.pdf", "notes/p.pdf", "notes/A.md"]);
  assert.deepEqual(
    index
      .resolveLinkCandidates("p.pdf", "notes/A.md", "markdown")
      .map((file) => file.path),
    ["notes/p.pdf", "p.pdf"],
  );
});

test("a wikilink keeps Obsidian's rules: the vault root's file is not beaten by the sibling", () => {
  const index = vault(["p.pdf", "notes/p.pdf", "notes/A.md"]);
  assert.equal(
    index.resolveLink("p.pdf", "notes/A.md", "wikilink")?.path,
    "p.pdf",
  );
});
