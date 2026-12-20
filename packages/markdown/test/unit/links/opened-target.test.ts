import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { provideHostServices, type PanelShell } from "../../../src/shared/host";
import { linkPlaces } from "../../../src/shared/link-location";
import { linksHost } from "../../../src/plugins/links/host";
import { protocol } from "../../../src/plugins/links/protocol";
import { rpcPair } from "../../support/rpc-pair";
import { fakeHost } from "../../support/vscode-fake";
import { memoryVaults, uriOf } from "../views/fakes";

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

test("Markdown clicks use the index suffix after disk misses", async (t) => {
  const { index } = memoryVaults({
    "new/A.md": "",
    "old/assets/image.png": "",
    "new.md": "",
  });
  const root = createRoot();
  const pair = rpcPair();
  t.after(async () => {
    await root.dispose();
    await pair.dispose();
  });
  root.provide("rpc", pair.host);
  root.provide("vault", index);
  root.provide("resources", {
    async load() {
      throw new Error("unused");
    },
  });
  const opened: string[] = [];
  const requests: string[] = [];
  provideHostServices(
    root,
    fakeHost({
      navigation: {
        async resolve({ path, fallbackPath }) {
          requests.push(path);
          const match = linkPlaces(path, "new/A.md", fallbackPath).find(
            (place) => place && index.file(place),
          );
          return match ? uriOf(match) : undefined;
        },
        async open(_root, uri) {
          opened.push(uri);
        },
      },
    }),
  );
  root.plugin(linksHost, {
    panel: {
      id: "pane",
      document: { uri: uriOf("new/A.md") },
      active: () => true,
    } as PanelShell,
  });
  await root.settled();
  const click = (href: string, wiki = false) =>
    pair.client.call(protocol, "open", { href, wiki, side: false });
  assert.equal(await click("assets/image.png"), true);
  assert.deepEqual(requests, ["assets/image.png"]);
  assert.deepEqual(opened, [uriOf("old/assets/image.png")]);
});
