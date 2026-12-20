import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { metadata } from "../../../src/markdown/metadata";
import type { Resources } from "../../../src/plugins/resources/api";
import { resourcesHost } from "../../../src/plugins/resources/host";
import { resourcesWebview } from "../../../src/plugins/resources/webview";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { provideHostServices } from "../../../src/shared/host";
import type { PanelShell } from "../../../src/shared/host";
import { fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

const ROOT = "file:///vault";
const NOTE = `${ROOT}/Note.md`;

/** A note's panel and its page, over the vault `notes` (path to text). */
async function notePage(notes: Record<string, string>) {
  const pair = rpcPair();
  const vault = new MemoryVaultIndex({
    root: ROOT,
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.replaceFiles(
    Object.keys(notes).map((path) => ({
      uri: `${ROOT}/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  for (const [path, text] of Object.entries(notes)) {
    vault.setMetadata(path, metadata(text));
  }
  const host = createRoot();
  provideHostServices(host, fakeHost({}));
  host.provide("rpc", pair.host);
  host.provide("vault", vault);
  host.plugin(resourcesHost, {
    panel: {
      document: { uri: NOTE },
      resource: (uri: string) => uri,
    } as unknown as PanelShell,
  });
  const page = createRoot();
  page.provide("rpc", pair.client);
  page.plugin(resourcesWebview);
  let resources: Resources | undefined;
  page.plugin({
    name: "reader",
    inject: { required: ["resources"] },
    apply(ctx) {
      resources = ctx.resources;
    },
  });
  await Promise.all([host.settled(), page.settled()]);
  return {
    vault,
    resources: resources!,
    async dispose() {
      await page.dispose();
      await host.dispose();
      await pair.dispose();
    },
  };
}

test("a note's base blocks get the vault's notes, with the note as `this`, in one request", async () => {
  const page = await notePage({ "Note.md": "", "A.md": "[[Note]]" });
  const bases = page.resources.bases!;
  const first = bases(NOTE);
  // Every other block of the note while the first request runs.
  assert.equal(bases(NOTE), first);
  const { entries, thisEntry } = await first;
  assert.deepEqual(
    entries.map((entry) => entry.path),
    ["A.md", "Note.md"],
  );
  assert.equal(thisEntry?.path, "Note.md");
  assert.deepEqual(thisEntry?.backlinks, ["A.md"]);
  await page.dispose();
});

test("after a vault change a base block reads the changed notes", async () => {
  const page = await notePage({ "Note.md": "", "A.md": "" });
  await page.resources.bases!(NOTE);
  page.vault.setMetadata("A.md", metadata("[[Note]] #new"));
  const { entries } = await page.resources.bases!(NOTE);
  assert.deepEqual(
    entries.map((entry) => [entry.path, entry.backlinks, entry.tags]),
    [
      ["A.md", [], ["#new"]],
      ["Note.md", ["A.md"], []],
    ],
  );
  await page.dispose();
});

test("the page cannot ask for the notes of a base in a note it never showed", async () => {
  const page = await notePage({ "Note.md": "", "Secret.md": "" });
  await assert.rejects(page.resources.bases!(`${ROOT}/Secret.md`));
  await page.dispose();
});
