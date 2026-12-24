import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { copiedLink } from "../../../src/plugins/links/copied-link";
import { linksHost } from "../../../src/plugins/links/host";
import { protocol } from "../../../src/plugins/links/protocol";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { provideHostServices } from "../../../src/shared/host";
import type { PanelShell } from "../../../src/shared/host";
import { rpcPair } from "../../support/rpc-pair";
import { fakeHost } from "../../support/vscode-fake";

function vault() {
  const index = new MemoryVaultIndex({
    root: "memory:/vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles(
    [
      "Plan.md",
      "Daily.md",
      "Sub/Deep note.md",
      "photo.png",
      "Old.markdown",
    ].map((path) => ({
      uri: `memory:/vault/${encodeURI(path)}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  return index;
}

/** Copy Link on `href` in Daily.md, as each style writes it. */
function copy(href: string, wiki: boolean) {
  const where = { holder: "Daily.md", note: "Daily.md" };
  const link = { href, wiki };
  return [
    copiedLink(vault(), link, { ...where, useWikilinks: true }),
    copiedLink(vault(), link, { ...where, useWikilinks: false }),
  ];
}

test("Copy Link writes a new link to the same note or file in the vault's style", () => {
  // The alias goes; the heading stays, encoded for Markdown.
  assert.deepEqual(copy("Plan|the plan", true), [
    "[[Plan]]",
    "[Plan](Plan.md)",
  ]);
  assert.deepEqual(copy("Plan#My Goals", true), [
    "[[Plan#My Goals]]",
    "[Plan](Plan.md#My%20Goals)",
  ]);
  assert.deepEqual(copy("Plan.md#My%20Goals", false), [
    "[[Plan#My Goals]]",
    "[Plan](Plan.md#My%20Goals)",
  ]);
  assert.deepEqual(copy("Plan#^a1b2c3", true), [
    "[[Plan#^a1b2c3]]",
    "[Plan](Plan.md#^a1b2c3)",
  ]);
  // A file that is no note has no display text in Markdown, and no `!`.
  assert.deepEqual(copy("photo.png", true), ["[[photo.png]]", "[](photo.png)"]);
  assert.deepEqual(copy("Deep note", true), [
    "[[Deep note]]",
    "[Deep note](Deep%20note.md)",
  ]);
  assert.deepEqual(copy("Old", true), [
    "[[Old.markdown]]",
    "[Old](Old.markdown)",
  ]);
  // A heading of the note you are in.
  assert.deepEqual(copy("#Goals", true), ["[[#Goals]]", "[Daily](#Goals)"]);
});

test("Copy Link on a missing note keeps the path as written", () => {
  assert.deepEqual(copy("Folder/New#H", true), [
    "[[Folder/New#H]]",
    "[New](Folder/New.md#H)",
  ]);
  assert.deepEqual(copy("Meeting%202.0", false), [
    "[[Meeting 2.0]]",
    "[Meeting 2.0](Meeting%202.0.md)",
  ]);
  assert.equal(copy("board.canvas", true)[1], "[](board.canvas)");
  assert.equal(copy("gone.png", true)[1], "[](gone.png)");
});

test("the links host copies a link or an address and says so", async () => {
  const root = createRoot();
  const pair = rpcPair();
  const copied: string[] = [];
  const notices: string[] = [];
  root.provide("rpc", pair.host);
  root.provide("resources", {
    async load() {
      throw new Error("unused");
    },
  });
  root.provide("vault", vault());
  provideHostServices(
    root,
    fakeHost({
      clipboard: { write: async (text) => void copied.push(text) },
      dialogs: { inform: (message) => void notices.push(message) },
      settings: {
        forNote: () => ({
          preset: "obsidian",
          mode: "livePreview",
          features: {
            links: { enabled: true, config: { useWikilinks: false } },
          },
        }),
      },
    }),
  );
  root.plugin(linksHost, {
    panel: {
      id: "pane",
      document: { uri: "memory:/vault/Daily.md" },
      active: () => true,
    } as PanelShell,
  });
  await root.settled();
  await pair.client.call(protocol, "copy", {
    href: "Plan",
    wiki: true,
    external: false,
  });
  await pair.client.call(protocol, "copy", {
    href: "www.example.com",
    wiki: false,
    external: true,
  });
  assert.deepEqual(copied, ["[Plan](Plan.md)", "www.example.com"]);
  assert.deepEqual(notices, [
    "Copied to your clipboard",
    "URL copied to your clipboard",
  ]);
  await root.dispose();
  await pair.dispose();
});
