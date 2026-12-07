import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MARKDOWN_GLOB,
  hiddenByExclude,
  inDependencyFolder,
  isMarkdownPath,
  scanExclude,
} from "../../src/shared/markdown-scan";

test("notes are .md and .markdown, in any case", () => {
  for (const path of ["/a/n.md", "/a/n.markdown", "/a/N.MD", "/a/n.Markdown"]) {
    assert.equal(isMarkdownPath(path), true, path);
  }
  for (const path of ["/a/n.mdx", "/a/n.md.bak", "/a/markdown", "/a/n.pdf"]) {
    assert.equal(isMarkdownPath(path), false, path);
  }
  assert.equal(MARKDOWN_GLOB, "**/*.{md,markdown}");
});

test("the exclude joins the dependency folders with what files.exclude hides", () => {
  assert.equal(scanExclude(undefined), "{**/node_modules/**,**/.git/**}");
  assert.equal(
    scanExclude({
      "**/.git": true,
      "**/.DS_Store": true,
      "**/shown": false,
      "**/generated": { when: "$(basename).ts" },
    }),
    "{**/node_modules/**,**/.git/**,**/.git,**/.DS_Store}",
  );
});

test("a malformed files.exclude adds nothing", () => {
  for (const value of [null, "**/x", 3, true, []]) {
    assert.equal(scanExclude(value), "{**/node_modules/**,**/.git/**}");
  }
});

test("a note in node_modules or .git is a dependency's, wherever it is", () => {
  for (const path of [
    "node_modules/pkg/README.md",
    "docs/node_modules/a/b/c.md",
    ".git/info/n.md",
    "a/.git/n.md",
  ]) {
    assert.equal(inDependencyFolder(path), true, path);
  }
  for (const path of [
    "README.md",
    "notes/node_modules.md",
    "notes/.github/n.md",
    "node_modules-notes/n.md",
  ]) {
    assert.equal(inDependencyFolder(path), false, path);
  }
});

test("files.exclude hides a note when a glob matches it or a folder above it", () => {
  const hidden = (path: string, value: unknown) => hiddenByExclude(path, value);
  const exclude = {
    "**/drafts": true,
    "**/*.tmp.md": true,
    "archive/**": true,
    "{old,older}/*.md": true,
    "**/[0-9]*.md": true,
    "[!a-c]x/*.md": true,
    "**/shown": false,
    "**/generated": { when: "$(basename).ts" },
  };
  for (const path of [
    "drafts/n.md",
    "a/b/drafts/deeper/n.md",
    "notes/x.tmp.md",
    "archive/2020/n.md",
    "old/n.md",
    "older/n.md",
    "notes/2020-01.md",
    "dx/n.md",
  ]) {
    assert.equal(hidden(path, exclude), true, path);
  }
  for (const path of [
    "draftsman.md",
    "a/drafts.md",
    "notes/n.md",
    "notes/shown/n.md",
    "generated/n.md",
    "archive.md",
    "old/sub/n.md",
    "notes/n2020.md",
    "ax/n.md",
  ]) {
    assert.equal(hidden(path, exclude), false, path);
  }
});

test("a files.exclude that is malformed or has a glob it cannot read hides nothing", () => {
  for (const value of [undefined, null, "**/x", 3, [], {}, { "{a,b": true }]) {
    assert.equal(hiddenByExclude("a/b.md", value), false);
  }
  assert.equal(hiddenByExclude("a/(b).md", { "a/(b).md": true }), true);
});
