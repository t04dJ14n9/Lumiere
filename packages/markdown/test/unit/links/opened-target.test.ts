import test from "node:test";
import assert from "node:assert/strict";
import { openedVaultTarget } from "../../../src/plugins/links/target";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

test("a markdown link names the sibling a click opens, not the vault root's twin; navigation still resolves it", () => {
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.replaceFiles(
    ["topic.md", "notes/topic.md", "notes/source.md"].map((path) => ({
      uri: `file:///vault/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  // The click tries the note's own folder before the vault root, so the index
  // names the same file a click opens (`linkCandidatePaths`).
  assert.equal(
    vault.resolveLink("topic.md", "notes/source.md", "markdown")?.path,
    "notes/topic.md",
  );
  assert.equal(
    openedVaultTarget(vault, "topic.md", "notes/source.md", false),
    undefined,
  );
  assert.equal(
    openedVaultTarget(vault, "topic.md", "notes/source.md", true),
    "file:///vault/topic.md",
  );
});
