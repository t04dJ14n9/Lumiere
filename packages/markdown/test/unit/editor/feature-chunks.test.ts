import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { readFirstViewPreload } from "../../../src/host/feature-chunks";

async function extension(chunks?: unknown) {
  const root = await mkdtemp(path.join(tmpdir(), "feature-chunks-"));
  if (chunks) {
    const webview = path.join(root, "dist", "markdown", "webview");
    await mkdir(webview, { recursive: true });
    await writeFile(
      path.join(webview, "feature-chunks.json"),
      JSON.stringify(chunks),
    );
  }
  return { fsPath: root };
}

test("the page preloads its entry and the chunks of the first-view features that are on by default", async () => {
  const { files } = readFirstViewPreload(
    await extension({
      properties: ["webview/properties.js", "webview/yaml.js"],
      tables: ["webview/tables.js", "webview/yaml.js"],
      // Off by default, and not a first-view feature.
      vim: ["webview/vim.js"],
      gitBlame: ["webview/blame.js"],
    }),
  );
  assert.deepEqual(files, [
    "webview/editor.js",
    "webview/properties.js",
    "webview/yaml.js",
    "webview/tables.js",
  ]);
});

test("the part only a note with frontmatter needs is named, for the page to drop", async () => {
  const { files, withFrontmatter } = readFirstViewPreload(
    await extension({
      properties: [
        "webview/properties.js",
        "webview/markdown-it.js",
        "webview/shared.js",
      ],
      tables: ["webview/tables.js", "webview/shared.js"],
    }),
  );
  assert.deepEqual(withFrontmatter, [
    "webview/properties.js",
    "webview/markdown-it.js",
  ]);
  for (const file of withFrontmatter) {
    assert.ok(files.includes(file), `${file} is still hinted for such a note`);
  }
});

test("a build without a chunk list preloads nothing", async () => {
  assert.deepEqual(readFirstViewPreload(await extension()), {
    files: [],
    withFrontmatter: [],
  });
});
