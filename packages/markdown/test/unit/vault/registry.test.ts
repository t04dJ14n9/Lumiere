import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import type {
  VaultChange,
  Vaults,
  VaultSystem,
} from "../../../src/plugins/vault/api";
import { vaultHost, vaultsHost } from "../../../src/plugins/vault/host";
import { fakeHost } from "../../support/vscode-fake";
import { MemoryFileSystem, memorySystem, wait } from "./memory-fs";

const counts = (map: ReadonlyMap<string, number>) => Object.fromEntries(map);

async function start(fs: MemoryFileSystem, markers: string[] = []) {
  const host = memorySystem(fs, markers);
  const root = createRoot();
  root.provide("vaultSystem", host.value);
  root.plugin(vaultsHost);
  await root.settled();
  return {
    root,
    host,
    vaults: root.service("vaults") as Vaults,
  };
}

test("notes in one vault share one index; a marker folder starts its own vault", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "[[B]]",
    "B.md": "",
    "sub/C.md": "[[D]]",
    "sub/D.md": "",
  });
  const { root, vaults } = await start(fs, ["memory:///vault/sub/.obsidian"]);
  const a = await vaults.forDocument("memory:///vault/A.md");
  const b = await vaults.forDocument("memory:///vault/B.md");
  const c = await vaults.forDocument("memory:///vault/sub/C.md");
  assert.equal(a, b);
  assert.equal(a.index.root, "memory:///vault");
  assert.equal(c.index.root, "memory:///vault/sub");
  await c.settled();
  assert.deepEqual(counts(c.index.resolvedLinks("C.md")), { "D.md": 1 });
  assert.equal(vaults.all().length, 2);
  await root.dispose();
});

test("a root-marker query checks marker files only: nothing is listed, parsed or indexed", async () => {
  const fs = new MemoryFileSystem({ "A.md": "", "sub/B.md": "" });
  const { root, host, vaults } = await start(fs, [
    "memory:///vault/sub/.obsidian",
  ]);
  const listed = mock.method(fs, "list");
  const parsers = mock.method(host.value, "createParser");
  assert.equal(await vaults.hasRootMarker("memory:///vault/A.md"), false);
  assert.equal(await vaults.hasRootMarker("memory:///vault/sub/B.md"), true);
  assert.equal(await vaults.hasRootMarker("memory:///elsewhere/C.md"), false);
  assert.equal(listed.mock.callCount(), 0);
  assert.equal(parsers.mock.callCount(), 0);
  assert.deepEqual(vaults.all(), []);
  await root.dispose();
});

test("typing in an open note updates its vault's index; closing restores the file", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "", "C.md": "" });
  const { root, host, vaults } = await start(fs);
  const vault = await vaults.forDocument("memory:///vault/A.md");
  await vault.settled();
  host.type("memory:///vault/A.md", "[[C]]");
  await wait(400);
  await vault.settled();
  assert.deepEqual(counts(vault.index.resolvedLinks("A.md")), { "C.md": 1 });
  host.close("memory:///vault/A.md");
  await vault.settled();
  assert.deepEqual(counts(vault.index.resolvedLinks("A.md")), { "B.md": 1 });
  await root.dispose();
});

test("index changes become vault/changed and vault/resolved events with the vault root", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, vaults } = await start(fs);
  const changes: [string, VaultChange][] = [];
  const resolved: string[] = [];
  root.on("vault/changed", (vaultRoot, change) =>
    changes.push([vaultRoot, change]),
  );
  root.on("vault/resolved", (vaultRoot) => resolved.push(vaultRoot));
  const vault = await vaults.forDocument("memory:///vault/A.md");
  await vault.settled();
  fs.create("B.md", "");
  await vault.settled();
  assert.deepEqual(changes.at(-1), [
    "memory:///vault",
    { type: "modify", path: "B.md" },
  ]);
  assert.ok(
    changes.some(
      ([, change]) => change.type === "create" && change.path === "B.md",
    ),
  );
  assert.ok(resolved.includes("memory:///vault"));
  await root.dispose();
});

test("a note outside the workspace is a vault of its own folder", async () => {
  const fs = new MemoryFileSystem();
  const { root, vaults } = await start(fs);
  const outside = await vaults.forDocument("file:///Downloads/Note.md");
  assert.equal(outside.index.root, "file:///Downloads");
  assert.equal(
    outside.pathOf("file:///Downloads/My%20Image.png"),
    "My Image.png",
  );
  assert.equal(vaults.all().length, 0, "not indexed");
  await root.dispose();
});

test("each panel's vault service is the shared index of its note's vault", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, vaults } = await start(fs);
  const panel = root.plugin(vaultHost, { documentUri: "memory:///vault/A.md" });
  await root.settled();
  assert.equal(panel.state, "active");
  assert.equal(
    root.service("vault"),
    (await vaults.forDocument("memory:///vault/A.md")).index,
  );
  await root.dispose();
});

test("locate and text give a note's vault, path and current text", async () => {
  const fs = new MemoryFileSystem({ "A.md": "saved" });
  const { root, host, vaults } = await start(fs);
  const located = await vaults.locate("memory:///vault/A.md");
  assert.equal(located?.path, "A.md");
  assert.equal(await vaults.locate("file:///elsewhere/B.md"), undefined);
  assert.equal(await vaults.text("memory:///vault/A.md"), "saved");
  host.type("memory:///vault/A.md", "unsaved");
  assert.equal(await vaults.text("memory:///vault/A.md"), "unsaved");
  host.close("memory:///vault/A.md");
  assert.equal(await vaults.text("memory:///vault/A.md"), "saved");
  assert.equal((await vaults.forWorkspace())?.index.root, "memory:///vault");
  await root.dispose();
});

/** The vaults service with a navigation that records opens, and the warnings logged. */
async function startOpening(
  fs: MemoryFileSystem,
  configure: (system: VaultSystem) => void = () => {},
) {
  const host = memorySystem(fs);
  configure(host.value);
  const warnings: unknown[][] = [];
  const opens: unknown[][] = [];
  const root = createRoot({
    logger: {
      debug() {},
      error() {},
      warn: (...args: unknown[]) => warnings.push(args),
    },
  });
  root.provide("vaultSystem", host.value);
  root.provide(
    "navigation",
    fakeHost({
      navigation: {
        open: async (...args: unknown[]) => {
          opens.push(args);
        },
      },
    }).navigation,
  );
  root.plugin(vaultsHost);
  await root.settled();
  return { root, vaults: root.service("vaults") as Vaults, warnings, opens };
}

test("opening a note its vault cannot place logs a warning", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, vaults, warnings, opens } = await startOpening(fs);
  // In the workspace folder, but not a path in the vault (bad escape).
  await vaults.open("memory:///vault/%E0.md");
  assert.deepEqual(opens, []);
  assert.equal(warnings.length, 1);
  assert.match(String(warnings[0]![0]), /Could not open/);
  assert.match(String(warnings[0]![1]), /%E0\.md/);
  await root.dispose();
});

test("where file names ignore case, a note's URI in other case still opens in its vault", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, vaults, warnings, opens } = await startOpening(fs, (system) => {
    // As VS Code's getWorkspaceFolder on Windows and macOS.
    system.workspaceFolder = (uri) =>
      uri.toLowerCase().startsWith("memory:///vault/")
        ? "memory:///vault"
        : undefined;
    system.ignoresCase = () => true;
  });
  await vaults.open("memory:///VAULT/A.md");
  assert.deepEqual(opens, [
    ["memory:///vault", "memory:///VAULT/A.md", "", "here", undefined],
  ]);
  assert.equal((await vaults.locate("memory:///Vault/A.md"))?.path, "A.md");
  assert.deepEqual(warnings, []);
  await root.dispose();
});

test("a note outside the workspace opens in its own folder's vault", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, vaults, warnings, opens } = await startOpening(fs);
  await vaults.open("file:///Downloads/Note.md", { side: true });
  assert.deepEqual(opens, [
    ["file:///Downloads", "file:///Downloads/Note.md", "", "side", undefined],
  ]);
  assert.deepEqual(warnings, []);
  await root.dispose();
});

test("notes in one folder outside the workspace share its listing until the folder changes", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, host, vaults } = await start(fs);
  const first = await vaults.forDocument("file:///Downloads/One.md");
  const second = await vaults.forDocument("file:///Downloads/Two.md");
  assert.equal(second.index, first.index);
  assert.equal(fs.listings, 1);
  assert.equal(host.folderWatchers(), 1);
  host.changeFolder("file:///Downloads");
  await vaults.forDocument("file:///Downloads/Two.md");
  assert.equal(fs.listings, 2, "a change in the folder lists it again");
  await vaults.forDocument("file:///Other/Note.md");
  assert.equal(fs.listings, 3, "another folder is listed on its own");
  assert.equal(host.folderWatchers(), 2);
  await root.dispose();
  assert.equal(host.folderWatchers(), 0, "disposing stops every folder watch");
});

test("untitled notes have no folder on disk, so they share no listing and no watch", async () => {
  const fs = new MemoryFileSystem();
  const { root, host, vaults } = await start(fs);
  const first = await vaults.forDocument("untitled:Untitled-1");
  const second = await vaults.forDocument("untitled:Untitled-2");
  assert.equal(host.folderWatchers(), 0);
  assert.notEqual(second.index, first.index);
  await root.dispose();
});

test("only a file: folder outside the workspace is kept and watched; other schemes are listed each time", async () => {
  const fs = new MemoryFileSystem();
  const { root, host, vaults } = await start(fs);
  const first = await vaults.forDocument("git:/repo/notes/A.md");
  const second = await vaults.forDocument("git:/repo/notes/B.md");
  assert.equal(host.folderWatchers(), 0);
  assert.notEqual(second.index, first.index);
  assert.equal(fs.listings, 2);
  await root.dispose();
});

test("a change while a folder's listing is pending forgets the listing, and the next note lists it again", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  let releaseListing: () => void = () => {};
  fs.gate = new Promise<void>((resolve) => {
    releaseListing = resolve;
  });
  const { root, host, vaults } = await start(fs);
  await vaults.forDocument("file:///Downloads/One.md");
  host.changeFolder("file:///Downloads");
  assert.equal(host.folderWatchers(), 0);
  releaseListing();
  await vaults.forDocument("file:///Downloads/One.md");
  assert.equal(fs.listings, 2);
  assert.equal(host.folderWatchers(), 1);
  await root.dispose();
});

test("a folder whose listing fails is forgotten, so the next note in it lists it again", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, host, vaults } = await start(fs);
  const list = host.value.list;
  let unreadable = true;
  host.value.list = (folder, limit, shallow) =>
    unreadable
      ? Promise.reject(new Error("unreadable"))
      : list(folder, limit, shallow);
  const failed = await vaults.forDocument("file:///Downloads/One.md");
  await failed.settled();
  assert.equal(host.folderWatchers(), 0);
  unreadable = false;
  const retried = await vaults.forDocument("file:///Downloads/One.md");
  await retried.settled();
  assert.equal(host.folderWatchers(), 1);
  assert.equal(fs.listings, 1);
  await root.dispose();
});

test("a listing that fails after its folder changed leaves the folder's current listing in place", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const { root, host, vaults } = await start(fs);
  const list = host.value.list;
  let rejectFirst: (error: Error) => void = () => {};
  let calls = 0;
  host.value.list = (folder, limit, shallow) => {
    calls++;
    if (calls === 1) {
      return new Promise((_, reject) => {
        rejectFirst = reject;
      });
    }
    return list(folder, limit, shallow);
  };
  const stale = await vaults.forDocument("file:///Downloads/One.md");
  host.changeFolder("file:///Downloads");
  await vaults.forDocument("file:///Downloads/One.md");
  rejectFirst(new Error("unreadable"));
  await stale.settled();
  await vaults.forDocument("file:///Downloads/One.md");
  assert.equal(calls, 2, "the current listing is reused, not listed again");
  assert.equal(host.folderWatchers(), 1);
  await root.dispose();
});
