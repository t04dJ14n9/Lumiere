import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  symlink,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, test } from "node:test";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
// First: files.ts imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as fake from "./support/fake-vscode";
import { vscodePdfFiles } from "../../src/extension/plugins/pdf/files";

let vault: string;
before(async () => {
  vault = await mkdtemp(path.join(os.tmpdir(), "lumiere-protected-"));
  // The fake has no workspace folders: the vault is the one folder here.
  Object.assign(fake.workspace, {
    getWorkspaceFolder: () => ({ uri: fake.Uri.file(vault) }),
    asRelativePath: (uri: fake.Uri) => path.relative(vault, uri.fsPath),
  });
});
after(() => rm(vault, { recursive: true, force: true }));

/** The save hashes its bytes once and passes the digest to the writer. */
function writeAtomic(uri: string, bytes: Uint8Array) {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return vscodePdfFiles.writeAtomic!(uri, bytes, sha256);
}

async function pdfAt(relative: string): Promise<string> {
  const file = path.join(vault, relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, "%PDF-original");
  return pathToFileURL(file).href;
}

test("the host refuses to write a PDF in a protected folder, whoever asks", async () => {
  const uri = await pdfAt(".raw/paper.pdf");
  await assert.rejects(
    writeAtomic(uri, new TextEncoder().encode("%PDF-new")),
    /protected folder/u,
  );
  assert.equal(
    await readFile(path.join(vault, ".raw/paper.pdf"), "utf8"),
    "%PDF-original",
  );
});

test("the protected folders come from lumiere.pdf.annotations.protectedFolders", async () => {
  const key = ".lumiere.pdf.annotations.protectedFolders";
  fake.configuration.set(key, ["sources"]);
  try {
    const inbox = await pdfAt("inbox/paper.pdf");
    await writeAtomic(inbox, new TextEncoder().encode("%PDF-a"));
    assert.equal(
      await readFile(path.join(vault, "inbox/paper.pdf"), "utf8"),
      "%PDF-a",
    );
    const source = await pdfAt("sources/paper.pdf");
    await assert.rejects(
      writeAtomic(source, new TextEncoder().encode("%PDF-b")),
      /protected folder/u,
    );
  } finally {
    fake.configuration.delete(key);
  }
});

test("a matching workspace name or ancestor leaves ordinary PDFs writable", async () => {
  const key = ".lumiere.pdf.annotations.protectedFolders";
  fake.configuration.set(key, ["src"]);
  const original = {
    getWorkspaceFolder: fake.workspace.getWorkspaceFolder,
    asRelativePath: fake.workspace.asRelativePath,
  };
  try {
    for (const relative of ["src", "src/project"]) {
      const root = path.join(vault, relative);
      Object.assign(fake.workspace, {
        getWorkspaceFolder: () => ({ uri: fake.Uri.file(root) }),
        asRelativePath: (file: fake.Uri) => path.relative(root, file.fsPath),
      });
      const uri = await pdfAt(relative + "/reading.pdf");
      await writeAtomic(uri, new TextEncoder().encode("%PDF-new"));
      assert.equal(
        await readFile(path.join(root, "reading.pdf"), "utf8"),
        "%PDF-new",
      );
      const protectedUri = await pdfAt(relative + "/src/source.pdf");
      await assert.rejects(
        writeAtomic(protectedUri, new Uint8Array()),
        /protected folder/u,
      );
    }
  } finally {
    fake.configuration.delete(key);
    Object.assign(fake.workspace, original);
  }
});

test("a directory link into the protected folder cannot overwrite its PDF", async () => {
  await pdfAt(".raw/linked.pdf");
  await symlink(
    path.join(vault, ".raw"),
    path.join(vault, "alias"),
    "junction",
  );
  await assert.rejects(
    writeAtomic(
      pathToFileURL(path.join(vault, "alias/linked.pdf")).href,
      new Uint8Array(),
    ),
    /protected folder/u,
  );
  assert.equal(
    await readFile(path.join(vault, ".raw/linked.pdf"), "utf8"),
    "%PDF-original",
  );
});

test("case variants follow the volume's directory identity", async () => {
  await pdfAt(".raw/case.pdf");
  const name = ".RAW/case.pdf";
  const aliasesProtected = await readFile(path.join(vault, name)).then(
    () => true,
    () => false,
  );
  const uri = await pdfAt(name);
  const writing = writeAtomic(uri, new Uint8Array([1]));
  if (aliasesProtected) {
    await assert.rejects(writing, /protected folder/u);
  } else {
    await writing;
    assert.equal(
      await readFile(path.join(vault, ".raw/case.pdf"), "utf8"),
      "%PDF-original",
    );
  }
});
