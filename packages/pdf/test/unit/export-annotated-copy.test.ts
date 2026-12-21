// Export Annotated Copy: a copy is a new file, never a replacement, and never
// written into a protected folder.
import "./support/install-fake-vscode";
import assert from "node:assert/strict";
import { mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type * as vscode from "vscode";
import * as fake from "./support/fake-vscode";
import {
  copyRefusal,
  writeNewCopy,
} from "../../src/extension/plugins/pdfAnnotations/export-copy";

const COPY = new Uint8Array([1, 2, 3]);
const file = (path: string): vscode.Uri => fake.Uri.file(path) as never;
const protectedFolder = (uri: vscode.Uri) =>
  uri.fsPath.startsWith("/vault/.raw/");

test("an annotated copy is written as a new file, with the bytes it was given", async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "vscodian-copy-"));
  const target = path.join(folder, "copy.pdf");
  await writeNewCopy(file(target), COPY);
  assert.deepEqual(await readFile(target), Buffer.from(COPY));
});

test("a file already at the destination is never replaced, a symbolic link to one included", async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "vscodian-copy-"));
  const existing = path.join(folder, "other.pdf");
  await writeFile(existing, "another PDF");
  await assert.rejects(writeNewCopy(file(existing), COPY), {
    code: "EEXIST",
  });
  const link = path.join(folder, "link.pdf");
  await symlink(existing, link);
  await assert.rejects(writeNewCopy(file(link), COPY), {
    code: "EEXIST",
  });
  assert.equal(await readFile(existing, "utf8"), "another PDF");
});

test("the copy never goes over its source, nor into a protected folder, whether or not the file there exists", () => {
  const source = file("/vault/papers/a.pdf");
  assert.equal(copyRefusal(source, source, protectedFolder), "source");
  // An existing PDF in a protected folder, and a new one there: both refused.
  assert.equal(
    copyRefusal(source, file("/vault/.raw/other.pdf"), protectedFolder),
    "protected",
  );
  assert.equal(
    copyRefusal(source, file("/vault/.raw/new.pdf"), protectedFolder),
    "protected",
  );
});

test("an ordinary new file beside the PDF is allowed", () => {
  const source = file("/vault/papers/a.pdf");
  assert.equal(
    copyRefusal(
      source,
      file("/vault/papers/a (annotated).pdf"),
      protectedFolder,
    ),
    undefined,
  );
});
