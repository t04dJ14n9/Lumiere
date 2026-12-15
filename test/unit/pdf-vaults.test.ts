import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { pdfVaults } from "../../src/pdf-vaults";
import { vaultsHost } from "../../packages/markdown/src/plugins/vault/host";
import {
  MemoryFileSystem,
  memorySystem,
} from "../../packages/markdown/test/unit/vault/memory-fs";

test("PDF citations reuse only the matching complete vault, preserving CRLF offsets and flagging dirty notes for disk reads", async () => {
  const base = "memory:///vault";
  const folder = base + "/sub";
  const noteUri = folder + "/n.md";
  const fs = new MemoryFileSystem({
    "sub/n.md":
      "See\r\n![a](/p.pdf#page=1) [b](p.pdf#page=2)\n`[code](p.pdf#page=3)`",
    "sub/p.pdf": "",
    "sub/other.pdf": "",
  });
  const system = memorySystem(fs, [folder + "/.obsidian"]);
  const root = createRoot();
  root.provide("vaultSystem", system.value);
  root.plugin(vaultsHost);
  await root.settled();
  const dirty: string[] = [];
  const bridge = pdfVaults(root, () => dirty);
  assert.equal(await bridge.sources(folder, "p.pdf"), undefined);
  assert.equal(fs.listings, 0);
  const vaults = root.service("vaults")!;
  await vaults.forWorkspace();
  assert.equal(await bridge.sources(folder, "p.pdf"), undefined);
  const vault = await vaults.forDocument(noteUri);
  await vault.settled();
  const reads = fs.reads;
  assert.deepEqual(await bridge.sources(folder, "p.pdf"), [
    {
      noteUri,
      links: [
        { target: "/p.pdf#page=1", linkOffset: 6 },
        { target: "p.pdf#page=2", linkOffset: 25 },
      ],
    },
  ]);
  assert.deepEqual(await bridge.sources(folder, "other.pdf"), []);
  assert.equal(fs.reads, reads);
  let changes = 0;
  const stop = bridge.onChange(() => {
    changes++;
  });
  dirty.push(noteUri);
  system.type(noteUri, "[b](/other.pdf#page=4)");
  await vault.settled(true);
  assert.ok(changes > 0);
  // The draft both removes a saved citation and adds one that must stay private.
  assert.deepEqual(await bridge.sources(folder, "p.pdf"), [{ noteUri }]);
  assert.deepEqual(await bridge.sources(folder, "other.pdf"), [{ noteUri }]);
  await stop();
  const before = changes;
  root.emit("vault/resolved", folder);
  assert.equal(changes, before);
  await root.dispose();
});

test("a vault still being built answers nothing, so the viewer's own scan serves meanwhile", async () => {
  const fs = new MemoryFileSystem({ "p.pdf": "", "n.md": "[x](p.pdf#page=1)" });
  let open!: () => void;
  fs.gate = new Promise<void>((resolve) => (open = resolve));
  const root = createRoot();
  root.provide("vaultSystem", memorySystem(fs).value);
  root.plugin(vaultsHost);
  await root.settled();
  const vaults = root.service("vaults")!;
  const building = vaults.forWorkspace();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(vaults.all().length, 1, "the vault exists while it is built");
  const bridge = pdfVaults(root);
  // The vault exists but its listing is held: no wait for it.
  assert.equal(await bridge.sources("memory:///vault", "p.pdf"), undefined);
  open();
  const vault = (await building)!;
  await vault.settled();
  assert.deepEqual(await bridge.sources("memory:///vault", "p.pdf"), [
    {
      noteUri: "memory:///vault/n.md",
      links: [{ target: "p.pdf#page=1", linkOffset: 0 }],
    },
  ]);
  await root.dispose();
});

test("a truncated vault still needs PDF discovery", async () => {
  const fs = new MemoryFileSystem({ "p.pdf": "", "n.md": "[x](p.pdf#page=1)" });
  fs.limit = 1;
  const root = createRoot();
  root.provide("vaultSystem", memorySystem(fs).value);
  root.plugin(vaultsHost);
  await root.settled();
  const vault = await root.service("vaults")!.forWorkspace();
  assert.equal(
    await pdfVaults(root).sources("memory:///vault", "p.pdf"),
    undefined,
  );
  assert.equal(vault?.index.isPartial, true);
  await root.dispose();
});
