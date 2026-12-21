import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chmod,
  lstat,
  mkdtemp,
  readFile,
  readdir,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { writeAtomicFile } from "../../src/host/atomic-write";

const digestOf = (bytes: string | Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

test("writeAtomicFile replaces target and returns the digest it is given", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vscodian-pdf-atomic-"));
  const target = path.join(dir, "doc.pdf");
  await writeFile(target, Buffer.from("%PDF-old"));
  const next = Buffer.from("%PDF-annotated-bytes");
  const { sha256 } = await writeAtomicFile(target, next, digestOf(next));
  assert.equal(sha256, createHash("sha256").update(next).digest("hex"));
  assert.equal(await readFile(target, "utf8"), "%PDF-annotated-bytes");
  assert.deepEqual(await readdir(dir), ["doc.pdf"]);
});

test("writeAtomicFile rejects when directory is missing", async () => {
  await assert.rejects(() =>
    writeAtomicFile(
      path.join("/no/such/dir", "x.pdf"),
      Buffer.from("x"),
      digestOf("x"),
    ),
  );
});

const POSIX = process.platform !== "win32";

async function newDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "vscodian-pdf-atomic-"));
}

async function modeOf(file: string): Promise<number> {
  return (await stat(file)).mode & 0o777;
}

async function withUmask(mask: number, write: () => Promise<unknown>) {
  const previous = process.umask(mask);
  try {
    await write();
  } finally {
    process.umask(previous);
  }
}

test(
  "an existing file keeps its permission bits whatever the umask",
  { skip: !POSIX },
  async () => {
    for (const mask of [0o022, 0o000]) {
      const target = path.join(await newDir(), "private.pdf");
      await writeFile(target, "%PDF-old");
      await chmod(target, 0o600);
      await withUmask(mask, () =>
        writeAtomicFile(target, Buffer.from("%PDF-new"), digestOf("%PDF-new")),
      );
      assert.equal(await modeOf(target), 0o600, `umask ${mask.toString(8)}`);
      assert.equal(await readFile(target, "utf8"), "%PDF-new");
    }
  },
);

test(
  "a new file gets the default mode the umask allows",
  { skip: !POSIX },
  async () => {
    const target = path.join(await newDir(), "new.pdf");
    await withUmask(0o022, () =>
      writeAtomicFile(target, Buffer.from("%PDF-new"), digestOf("%PDF-new")),
    );
    assert.equal(await modeOf(target), 0o644);
  },
);

test(
  "writing through a symbolic link replaces its target and keeps the link",
  { skip: !POSIX },
  async () => {
    const dir = await newDir();
    const real = path.join(dir, "real.pdf");
    const link = path.join(dir, "link.pdf");
    await writeFile(real, "%PDF-old");
    await chmod(real, 0o600);
    await symlink(real, link);
    await writeAtomicFile(link, Buffer.from("%PDF-new"), digestOf("%PDF-new"));
    assert.ok((await lstat(link)).isSymbolicLink());
    assert.equal(await readFile(real, "utf8"), "%PDF-new");
    assert.equal(await modeOf(real), 0o600);
    assert.deepEqual(await readdir(dir), ["link.pdf", "real.pdf"]);
  },
);

test(
  "a failed write leaves the original bytes and no temporary file",
  { skip: !POSIX || process.getuid?.() === 0 },
  async () => {
    const dir = await newDir();
    const target = path.join(dir, "doc.pdf");
    await writeFile(target, "%PDF-old");
    await chmod(dir, 0o555);
    try {
      await assert.rejects(() =>
        writeAtomicFile(target, Buffer.from("%PDF-new"), digestOf("%PDF-new")),
      );
    } finally {
      await chmod(dir, 0o755);
    }
    assert.equal(await readFile(target, "utf8"), "%PDF-old");
    assert.deepEqual(await readdir(dir), ["doc.pdf"]);
  },
);

test("writeAtomicFile keeps the digest its caller computed, without hashing the bytes again", async () => {
  const target = path.join(await newDir(), "doc.pdf");
  const { sha256 } = await writeAtomicFile(
    target,
    Buffer.from("%PDF-new"),
    "computed-once",
  );
  assert.equal(sha256, "computed-once");
  assert.equal(await readFile(target, "utf8"), "%PDF-new");
});

test(
  "a symbolic link to a missing file is refused, and the link stays",
  { skip: !POSIX },
  async () => {
    const dir = await newDir();
    const link = path.join(dir, "link.pdf");
    await symlink(path.join(dir, "missing.pdf"), link);
    await assert.rejects(
      () =>
        writeAtomicFile(link, Buffer.from("%PDF-new"), digestOf("%PDF-new")),
      /symbolic link to a missing file/u,
    );
    assert.ok((await lstat(link)).isSymbolicLink());
    assert.deepEqual(await readdir(dir), ["link.pdf"]);
  },
);
