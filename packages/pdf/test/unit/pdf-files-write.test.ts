import assert from "node:assert/strict";
import * as nodeCrypto from "node:crypto";
import * as fs from "node:fs/promises";
import * as nodeOs from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeAtomicFile } from "../../src/host/atomic-write";
import { loadModule } from "./support/load-module";

/** The part of VS Code's `Uri` that the PDF file adapter's writer uses. */
class Uri {
  constructor(
    readonly scheme: string,
    readonly fsPath: string,
  ) {}

  static file(fsPath: string): Uri {
    return new Uri("file", fsPath);
  }

  static parse(value: string): Uri {
    const url = new URL(value);
    const scheme = url.protocol.replace(/:$/u, "");
    return new Uri(
      scheme,
      scheme === "file" ? fileURLToPath(url) : decodeURIComponent(url.pathname),
    );
  }

  toString(): string {
    return pathToFileURL(this.fsPath).href;
  }
}

const POSIX = process.platform !== "win32";

/** `pdf-files.ts` as the extension loads it, refusing writes to files in `protectedDir`. */
function loadWriter(protectedDir: string) {
  const vscode = {
    Uri,
    workspace: { asRelativePath: (uri: Uri) => uri.fsPath },
  };
  const { vscodePdfFiles } = loadModule(
    new URL("../../src/extension/pdf-files.ts", import.meta.url),
    {
      vscode,
      "node:crypto": nodeCrypto,
      "node:fs/promises": fs,
      "node:os": nodeOs,
      "node:path": path,
      "@workshop/l10n": { t: (text: string) => text },
      "../host/pdf-hash": { hashInSlices: async () => "" },
      "../host/conditional-annotation-write": {
        replaceAnnotations: async () => true,
        replaceLocalAnnotations: async () => true,
      },
      "../host/atomic-write": { writeAtomicFile },
      "../shared/annotation-store": {
        annotationStoreName: (sha256: string) => sha256,
      },
      "../shared/bookmarks": {
        bookmarkStoreName: (sha256: string) => sha256,
      },
      "./protected-folders": {
        PROTECTED_FOLDERS: "lumiere.pdf.annotations.protectedFolders",
        isProtectedPdf: (uri: Uri) => path.dirname(uri.fsPath) === protectedDir,
      },
      "./workspace-files": loadModule(
        new URL("../../src/extension/workspace-files.ts", import.meta.url),
        { vscode },
      ),
    },
  ) as {
    vscodePdfFiles: {
      writeAtomic(
        uri: string,
        bytes: Uint8Array,
        sha256: string,
      ): Promise<unknown>;
    };
  };
  return vscodePdfFiles;
}

const digest = (bytes: Uint8Array) =>
  nodeCrypto.createHash("sha256").update(bytes).digest("hex");

/** A folder holding `.raw/paper.pdf`, which is protected, and an outside folder. */
async function folders() {
  const root = await fs.realpath(
    await fs.mkdtemp(path.join(nodeOs.tmpdir(), "lumiere-pdf-files-")),
  );
  const protectedDir = path.join(root, ".raw");
  await fs.mkdir(protectedDir);
  const original = path.join(protectedDir, "paper.pdf");
  await fs.writeFile(original, "%PDF-original");
  return { root, protectedDir, original };
}

test(
  "a symbolic link into a protected folder is refused, and the protected file keeps its bytes",
  { skip: !POSIX },
  async () => {
    const { root, protectedDir, original } = await folders();
    const link = path.join(root, "outside.pdf");
    await fs.symlink(original, link);
    await assert.rejects(
      () =>
        loadWriter(protectedDir).writeAtomic(
          Uri.file(link).toString(),
          Buffer.from("%PDF-overwritten"),
          digest(Buffer.from("%PDF-overwritten")),
        ),
      /protected folder/u,
    );
    assert.equal(await fs.readFile(original, "utf8"), "%PDF-original");
    assert.ok((await fs.lstat(link)).isSymbolicLink());
  },
);

test("a protected PDF is refused when it is written directly", async () => {
  const { protectedDir, original } = await folders();
  await assert.rejects(
    () =>
      loadWriter(protectedDir).writeAtomic(
        Uri.file(original).toString(),
        Buffer.from("%PDF-overwritten"),
        digest(Buffer.from("%PDF-overwritten")),
      ),
    /protected folder/u,
  );
  assert.equal(await fs.readFile(original, "utf8"), "%PDF-original");
});

test(
  "a symbolic link to a file outside the protected folders is written through",
  { skip: !POSIX },
  async () => {
    const { root, protectedDir } = await folders();
    await fs.mkdir(path.join(root, "notes"));
    const target = path.join(root, "notes", "paper.pdf");
    await fs.writeFile(target, "%PDF-old");
    const link = path.join(root, "link.pdf");
    await fs.symlink(target, link);
    await loadWriter(protectedDir).writeAtomic(
      Uri.file(link).toString(),
      Buffer.from("%PDF-new"),
      digest(Buffer.from("%PDF-new")),
    );
    assert.equal(await fs.readFile(target, "utf8"), "%PDF-new");
    assert.ok((await fs.lstat(link)).isSymbolicLink());
  },
);
