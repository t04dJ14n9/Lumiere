import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { provideHostServices } from "../../../src/shared/host";
import type { ObsidianConfigFiles } from "../../../src/plugins/obsidianCompat/api";
import { vaultsHost } from "../../../src/plugins/vault/host";
import { bookmarksHost } from "../../../src/plugins/bookmarks/host";
import { VIEW_ID } from "../../../src/plugins/bookmarks/tree";
import { fakeViews, render } from "../views/fakes";
import { MemoryFileSystem, memorySystem } from "../vault/memory-fs";

test("expanding the Bookmarks view opens no vault: no parser, no listing, no index", async () => {
  const fake = fakeViews();
  fake.host.workspace.folders = () => ["memory:///vault"];
  fake.setActive("memory:///vault/sub/Note.md");
  const fs = new MemoryFileSystem({ "sub/Note.md": "", "A.md": "" });
  const system = memorySystem(fs, ["memory:///vault/sub/.obsidian"]);
  const counts = { parsers: 0, listings: 0 };
  const { createParser, list } = system.value;
  system.value.createParser = () => {
    counts.parsers++;
    return createParser();
  };
  system.value.list = (...args) => {
    counts.listings++;
    return list(...args);
  };
  const reads: string[] = [];
  const files: ObsidianConfigFiles = {
    async read(root) {
      reads.push(root);
      return JSON.stringify({ items: [{ type: "file", path: "Note.md" }] });
    },
    watch: () => () => {},
  };
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaultSystem", system.value);
  root.provide("obsidianConfigFiles", files);
  root.plugin(vaultsHost);
  root.plugin(bookmarksHost);
  await root.settled();
  const view = fake.trees.get(VIEW_ID)!;
  assert.deepEqual(await render(view.source), ["Note"]);
  assert.deepEqual(reads, ["memory:///vault/sub"]);
  assert.deepEqual(counts, { parsers: 0, listings: 0 });
  assert.deepEqual(root.service("vaults")?.all(), []);
  await root.dispose();
});
