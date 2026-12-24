import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { pdfNoteOpener } from "../../src/pdf-note-opener";
import { vaultsHost } from "../../packages/markdown/src/plugins/vault/host";
import type {
  Navigation,
  NavigationIntent,
} from "../../packages/markdown/src/shared/host";
import {
  MemoryFileSystem,
  memorySystem,
} from "../../packages/markdown/test/unit/vault/memory-fs";

test("a PDF backlink's note opens in VSCodian at the link, beside the PDF or in the group given", async () => {
  const note = "memory:///vault/n.md";
  const fs = new MemoryFileSystem({ "n.md": "one\r\ntwo [p](p.pdf)" });
  const opened: unknown[] = [];
  const root = createRoot();
  root.provide("vaultSystem", memorySystem(fs).value);
  root.provide("navigation", {
    begin: () => ({ requestId: 1 }) as NavigationIntent,
    open: async (_root, uri, _fragment, place, at, intent) => {
      opened.push([uri, place, at, intent?.column]);
    },
  } as Navigation);
  const opener = pdfNoteOpener(root);
  assert.equal(await opener.open(note, 9), false);
  root.plugin(vaultsHost);
  await root.settled();
  assert.equal(await opener.open(note, 9), true);
  assert.equal(await opener.open(note, 9, 2), true);
  // The editor counts CRLF as one character.
  assert.deepEqual(opened, [
    [note, "side", 8, undefined],
    [note, "here", 8, 2],
  ]);
  await root.dispose();
});
