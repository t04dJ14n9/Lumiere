import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { noteFragment } from "../../../src/markdown/metadata/fragments";
import { SuggestionIndex } from "../../../src/plugins/suggest/sources";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

const NOTE =
  "## Pros | Cons\n\n## C# tips\n\n## 100%% sure\n\n## 中文 | 标题\n";

function headingLinks(useWikilinks: boolean): string[] {
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const [path, text] of [
    ["Home.md", ""],
    ["Note.md", NOTE],
  ] as const) {
    vault.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      size: text.length,
      mtime: 0,
      excluded: false,
    });
    vault.setMetadata(path, metadata(text));
  }
  return new SuggestionIndex(vault)
    .query(
      "Home.md",
      { kind: "heading", query: "", note: "Note" },
      useWikilinks,
    )
    .map((item) => item.insert);
}

test("a picked heading's link reaches it, whatever characters its text holds", () => {
  const wiki = headingLinks(true);
  assert.equal(wiki[0], "Pros Cons");
  assert.equal(wiki[1], "C tips");
  const markdown = headingLinks(false).map(
    (link) => /#([^#]*)\)$/u.exec(link)![1]!,
  );
  assert.equal(wiki.length, 4);
  for (const fragments of [wiki, markdown]) {
    const reached = fragments.map(
      (fragment) => noteFragment(NOTE, fragment)?.text.split("\n")[0],
    );
    assert.deepEqual(reached, NOTE.match(/^## .*$/gmu));
  }
});
