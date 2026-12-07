import test from "node:test";
import assert from "node:assert/strict";
import type { ObsidianConfigFiles } from "../../../src/plugins/obsidianCompat/api";
import { compatFixture, ROOT_A, ROOT_B } from "./fixture";

const BOOKMARKS_A = `${ROOT_A}/.obsidian/bookmarks.json`;

async function reader(options: Parameters<typeof compatFixture>[0] = {}) {
  const fixture = await compatFixture({ openRoots: [], ...options });
  const files = fixture.root.service(
    "obsidianConfigFiles",
  ) as ObsidianConfigFiles;
  return { fixture, files };
}

test("obsidianConfigFiles reads a vault's bookmarks.json by its root, and undefined when missing", async () => {
  const { fixture, files } = await reader();
  fixture.data.set(BOOKMARKS_A, '{"items":[]}');
  assert.equal(await files.read(ROOT_A, "bookmarks.json"), '{"items":[]}');
  assert.equal(await files.read(ROOT_B, "bookmarks.json"), undefined);
  assert.deepEqual(fixture.lookups, [], "no vault is resolved or indexed");
  await fixture.root.dispose();
});

test("obsidianConfigFiles follows the configured config folder", async () => {
  const { fixture, files } = await reader();
  fixture.values.set("obsidianCompat.configFolder", ".obsidian-work");
  fixture.data.set(`${ROOT_A}/.obsidian-work/bookmarks.json`, "work");
  assert.equal(await files.read(ROOT_A, "bookmarks.json"), "work");
  fixture.values.set("obsidianCompat.configFolder", "../outside");
  await assert.rejects(
    files.read(ROOT_A, "bookmarks.json"),
    /must be inside the vault/,
  );
  await fixture.root.dispose();
});

test("obsidianConfigFiles refuses a config file reached through a symbolic link", async () => {
  const { fixture, files } = await reader();
  fixture.data.set(BOOKMARKS_A, "{}");
  fixture.symlinks.add(`${ROOT_A}/.obsidian`);
  await assert.rejects(files.read(ROOT_A, "bookmarks.json"), /symlink/);
  await fixture.root.dispose();
});

test("obsidianConfigFiles watches the file until the watcher is disposed", async () => {
  const { fixture, files } = await reader();
  let changes = 0;
  const stop = files.watch(ROOT_A, "bookmarks.json", () => changes++);
  await fixture.change(BOOKMARKS_A, "{}");
  assert.equal(changes, 1);
  await stop();
  await fixture.change(BOOKMARKS_A, "[]");
  assert.equal(changes, 1);
  await fixture.root.dispose();
});
