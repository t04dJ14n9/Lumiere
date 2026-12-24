import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { MAX_PDF_BYTES, PdfSource } from "../../src/host/viewer/source";
import type { PdfFiles } from "../../src/shared/host";
import { RecentCache } from "../../src/shared/recent-cache";
import { fakePdfFiles } from "./support/pdf-files";

/** What a panel does with a read it sends: the viewer then has those bytes. */
async function readAndSend(source: PdfSource) {
  const bytes = await source.read();
  if (bytes) {
    source.sent(bytes.sha256);
  }
  return bytes;
}

/** A PDF whose bytes the test replaces, counting every whole-file read and hash. */
function file(initial: Uint8Array, overrides: Partial<PdfFiles> = {}) {
  let bytes = initial;
  const watchers = new Set<() => void>();
  const counts = { reads: 0, hashes: 0, watches: 0 };
  const files = fakePdfFiles({
    read: async () => {
      counts.reads++;
      // A read takes a while: another editor's read starts meanwhile.
      await new Promise((resolve) => setTimeout(resolve, 5));
      return bytes;
    },
    hash: async () => {
      counts.hashes++;
      return createHash("sha256").update(bytes).digest("hex");
    },
    watch: (_uri, onChange) => {
      counts.watches++;
      const watcher = () => onChange();
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    displayPath: () => "paper.pdf",
    ...overrides,
  });
  return {
    files,
    counts,
    watching: () => watchers.size,
    replace: (next: Uint8Array) => {
      bytes = next;
      for (const watcher of watchers) {
        watcher();
      }
    },
    set: (next: Uint8Array) => {
      bytes = next;
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 250));

test("a change on disk reads and hashes the file once, for the check and the reload", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await source.read();
  pdf.counts.reads = 0;
  pdf.replace(new Uint8Array([2]));
  await settled();
  assert.equal(changes, 1);
  const reloaded = await source.read();
  assert.deepEqual(new Uint8Array(reloaded!.data), new Uint8Array([2]));
  assert.deepEqual(pdf.counts, { reads: 1, hashes: 0, watches: 1 });
  // The next read is the file's again, not the bytes kept for that reload.
  await source.read();
  assert.equal(pdf.counts.reads, 2);
  source.dispose();
});

test("a change that leaves the bytes as they were reloads nothing", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  pdf.replace(new Uint8Array([1]));
  await settled();
  assert.equal(changes, 0);
  source.dispose();
});

test("bytes that were read but not sent are not the ones the viewer has", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  // A read of other bytes that the panel then drops: nothing was sent.
  pdf.replace(new Uint8Array([2]));
  await source.read();
  assert.equal(
    source.sha256,
    createHash("sha256")
      .update(new Uint8Array([1]))
      .digest("hex"),
  );
  pdf.replace(new Uint8Array([2]));
  await settled();
  assert.equal(changes, 1, "a change to them is still news to the viewer");
  source.dispose();
});

test("a cache of recent pages keeps the most recently used, up to its limit", () => {
  const cache = new RecentCache<number, string>(2);
  cache.set(1, "one");
  cache.set(2, "two");
  assert.equal(cache.get(1), "one");
  cache.set(3, "three");
  assert.equal(cache.get(2), undefined, "the least recently used went");
  assert.equal(cache.get(1), "one");
  assert.equal(cache.size, 2);
  // A failed read drops only its own entry, not a newer one under the key.
  cache.delete(1, "stale");
  assert.equal(cache.get(1), "one");
  cache.delete(1, "one");
  assert.equal(cache.get(1), undefined);
});

/** `count` editors of one PDF, each counting the changes it is told of. */
function editors(pdf: ReturnType<typeof file>, count: number) {
  const changes: number[] = [];
  const failures: string[] = [];
  const sources = Array.from({ length: count }, (_, index) => {
    changes.push(0);
    return new PdfSource("file:///paper.pdf", pdf.files, {
      changed: () => {
        changes[index] = (changes[index] ?? 0) + 1;
      },
      failed: (message) => failures.push(message),
    });
  });
  return { sources, changes, failures };
}

test("two editors of one PDF watch it once, and stop when both close", () => {
  const pdf = file(new Uint8Array([1]));
  const { sources } = editors(pdf, 2);
  assert.equal(pdf.counts.watches, 1);
  sources[0]!.dispose();
  assert.equal(pdf.watching(), 1);
  sources[1]!.dispose();
  assert.equal(pdf.watching(), 0);
});

test("a change on disk is read and hashed once for every editor of the PDF", async () => {
  const pdf = file(new Uint8Array([1]));
  const { sources, changes } = editors(pdf, 3);
  await Promise.all(sources.map((source) => source.read()));
  pdf.counts.reads = 0;
  pdf.replace(new Uint8Array([2]));
  await settled();
  assert.deepEqual(changes, [1, 1, 1]);
  const reloaded = await Promise.all(sources.map((source) => source.read()));
  for (const bytes of reloaded) {
    assert.deepEqual(new Uint8Array(bytes!.data), new Uint8Array([2]));
  }
  assert.equal(pdf.counts.reads, 1);
  for (const source of sources) {
    source.dispose();
  }
});

test("editors that open the PDF at once share one read of it", async () => {
  const pdf = file(new Uint8Array([1]));
  const { sources } = editors(pdf, 2);
  const [one, two] = await Promise.all(sources.map((source) => source.read()));
  assert.equal(pdf.counts.reads, 1);
  assert.equal(one?.sha256, two?.sha256);
  // A read after those is the file's again.
  await sources[0]!.read();
  assert.equal(pdf.counts.reads, 2);
  for (const source of sources) {
    source.dispose();
  }
});

test("a PDF over the size limit is refused before it is read, and says why", async () => {
  const pdf = file(new Uint8Array([1]), {
    size: async () => MAX_PDF_BYTES + 1,
  });
  const { sources, failures } = editors(pdf, 1);
  assert.equal(await sources[0]!.read(), undefined);
  assert.equal(pdf.counts.reads, 0);
  assert.match(
    failures[0] ?? "",
    /paper\.pdf is larger than 512 MB, the most VSCodian PDF opens/u,
  );
  sources[0]!.dispose();
});

test("a PDF that grew past the limit after its size was asked is refused too", async () => {
  // Only the length is looked at, so no 512 MB are made here.
  const pdf = file(new Uint8Array(16), {
    read: async () => ({ byteLength: MAX_PDF_BYTES + 1 }) as Uint8Array,
  });
  const { sources, failures } = editors(pdf, 1);
  assert.equal(await sources[0]!.read(), undefined);
  assert.match(failures[0] ?? "", /larger than 512 MB/u);
  sources[0]!.dispose();
});

test("deferred changes do not notify until they are released to be delivered", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await source.read();
  source.deferChanges();
  pdf.replace(new Uint8Array([2]));
  await settled();
  assert.equal(changes, 0);
  source.resumeChanges(true);
  assert.equal(changes, 1);
  const reloaded = await source.read();
  assert.deepEqual(new Uint8Array(reloaded!.data), new Uint8Array([2]));
  source.dispose();
});

test("a deferred change discarded after a write is not replayed", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await source.read();
  source.deferChanges();
  pdf.replace(new Uint8Array([2]));
  await settled();
  assert.equal(changes, 0);
  const written = new Uint8Array([3]);
  const sha256 = createHash("sha256").update(written).digest("hex");
  source.expectWrite(sha256);
  source.acceptWrite(sha256);
  source.resumeChanges(false);
  assert.equal(changes, 0);
  // The file is now the written bytes; a kept held change would still yield [2].
  pdf.set(written);
  const next = await source.read();
  assert.deepEqual(new Uint8Array(next!.data), written);
  source.dispose();
});

test("a second deferChanges does not require a second resume", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await source.read();
  source.deferChanges();
  source.deferChanges();
  pdf.replace(new Uint8Array([2]));
  await settled();
  assert.equal(changes, 0);
  source.resumeChanges(true);
  assert.equal(changes, 1);
  source.dispose();
});

test("a change held before this editor's own write is not delivered when the hold ends", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await source.read();
  source.deferChanges();
  pdf.replace(new Uint8Array([2]));
  await settled();
  const written = new Uint8Array([3]);
  const sha256 = createHash("sha256").update(written).digest("hex");
  source.expectWrite(sha256);
  source.acceptWrite(sha256);
  source.resumeChanges(true);
  assert.equal(changes, 0);
  source.dispose();
});

test("a change that arrives while this editor writes is delivered when the hold ends", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await source.read();
  source.deferChanges();
  const written = new Uint8Array([3]);
  const sha256 = createHash("sha256").update(written).digest("hex");
  source.expectWrite(sha256);
  pdf.replace(new Uint8Array([4]));
  await settled();
  source.acceptWrite(sha256);
  source.resumeChanges(true);
  // Judged by the file as it is after the write, which takes a read of it.
  await settled();
  assert.equal(changes, 1);
  const shown = await source.read();
  assert.deepEqual(new Uint8Array(shown!.data), new Uint8Array([4]));
  source.dispose();
});

test("a change read during this editor's write that the rename then replaced is not news", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  const written = new Uint8Array([3]);
  const sha256 = createHash("sha256").update(written).digest("hex");
  source.expectWrite(sha256);
  // Another program's bytes are read before the rename...
  pdf.replace(new Uint8Array([4]));
  await settled();
  // ...which then puts ours in their place.
  pdf.replace(written);
  source.acceptWrite(sha256);
  await settled();
  assert.equal(changes, 0);
  source.dispose();
});

/** A file read by snapshot: a read marked `slow` holds the bytes it opened until `release`. */
function slowReadFile() {
  const state = {
    disk: new Uint8Array([1]),
    slow: false,
    release: undefined as (() => void) | undefined,
    hashes: 0,
  };
  const pdf = file(state.disk, {
    read: async () => {
      const snapshot = state.disk;
      if (state.slow) {
        state.slow = false;
        await new Promise<void>((resolve) => (state.release = resolve));
      }
      return snapshot;
    },
    hash: async () => {
      state.hashes++;
      return createHash("sha256").update(state.disk).digest("hex");
    },
  });
  return { pdf, state };
}

test("a change read slowly across this editor's rename, finished after the write, is not news", async () => {
  const { pdf, state } = slowReadFile();
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  const written = new Uint8Array([3]);
  const sha256 = createHash("sha256").update(written).digest("hex");
  source.expectWrite(sha256);
  // Another program's bytes are opened for reading before the rename...
  state.slow = true;
  state.disk = new Uint8Array([4]);
  pdf.replace(state.disk);
  await settled();
  // ...and the read ends only after the rename and the write's end.
  state.disk = written;
  source.acceptWrite(sha256);
  state.release!();
  await settled();
  assert.equal(changes, 0);
  source.dispose();
});

test("once the rename has been heard, another program's change is news again, with no extra hash", async () => {
  const { pdf, state } = slowReadFile();
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  const written = new Uint8Array([3]);
  const sha256 = createHash("sha256").update(written).digest("hex");
  source.expectWrite(sha256);
  state.disk = written;
  source.acceptWrite(sha256);
  // The rename's own notification.
  pdf.replace(written);
  await settled();
  assert.equal(changes, 0);
  state.disk = new Uint8Array([4]);
  pdf.replace(state.disk);
  await settled();
  assert.equal(changes, 1);
  assert.equal(
    state.hashes,
    0,
    "the file is not hashed for a change judged by the read",
  );
  source.dispose();
});

test("a change read during a write that did not happen is delivered", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  source.expectWrite("c".repeat(64));
  pdf.replace(new Uint8Array([4]));
  await settled();
  source.writeFailed();
  await settled();
  assert.equal(changes, 1);
  source.dispose();
});

test("a held change that the file then reverts is not delivered, and its bytes are not shown", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  source.deferChanges();
  pdf.replace(new Uint8Array([2]));
  await settled();
  pdf.replace(new Uint8Array([1]));
  await settled();
  source.resumeChanges(true);
  assert.equal(changes, 0);
  const shown = await source.read();
  assert.deepEqual(new Uint8Array(shown!.data), new Uint8Array([1]));
  source.dispose();
});

const sha256Of = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

test("bytes restored on disk after this editor's save reload a viewer that shows other bytes", async () => {
  const before = new Uint8Array([1]);
  const after = new Uint8Array([2]);
  const pdf = file(before);
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  source.expectWrite(sha256Of(before));
  source.acceptWrite(sha256Of(before));
  pdf.replace(before);
  await settled();
  pdf.replace(after);
  await settled();
  assert.equal(changes, 1);
  await readAndSend(source);
  pdf.replace(before);
  await settled();
  assert.equal(changes, 2, "the restored bytes are news to this viewer");
  assert.equal(
    source.sha256,
    sha256Of(after),
    "until the reload the viewer's bytes are the other ones",
  );
  await readAndSend(source);
  assert.equal(source.sha256, sha256Of(before));
  source.dispose();
});

test("a restore reloads every editor of the PDF that shows other bytes", async () => {
  const before = new Uint8Array([1]);
  const after = new Uint8Array([2]);
  const pdf = file(before);
  const { sources, changes } = editors(pdf, 2);
  await Promise.all(sources.map((source) => readAndSend(source)));
  sources[0]!.expectWrite(sha256Of(before));
  sources[0]!.acceptWrite(sha256Of(before));
  pdf.replace(before);
  await settled();
  pdf.replace(after);
  await settled();
  await Promise.all(sources.map((source) => readAndSend(source)));
  pdf.replace(before);
  await settled();
  assert.deepEqual(changes, [2, 2]);
  for (const source of sources) {
    source.dispose();
  }
});

test("bytes a failed write named are news when another program writes them", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await readAndSend(source);
  source.expectWrite(sha256Of(new Uint8Array([2])));
  source.writeFailed();
  pdf.replace(new Uint8Array([2]));
  await settled();
  assert.equal(changes, 1);
  source.dispose();
});

test("a change held during a hold is not delivered again once a read has taken it", async () => {
  const pdf = file(new Uint8Array([1]));
  let changes = 0;
  const source = new PdfSource("file:///paper.pdf", pdf.files, {
    changed: () => changes++,
    failed: () => undefined,
  });
  await source.read();
  source.deferChanges();
  pdf.replace(new Uint8Array([2]));
  await settled();
  const shown = await source.read();
  assert.deepEqual(new Uint8Array(shown!.data), new Uint8Array([2]));
  source.resumeChanges(true);
  assert.equal(changes, 0);
  source.dispose();
});

test("a read of a view of a larger buffer hands over exactly the viewed bytes", async () => {
  const body = new TextEncoder().encode("%PDF-1.7 body");
  const pooled = Buffer.from(`xx${new TextDecoder().decode(body)}yy`);
  const regular = new Uint8Array(pooled.length).fill(0x7a);
  regular.set(body, 2);
  for (const view of [
    pooled.subarray(2, 2 + body.byteLength),
    regular.subarray(2, 2 + body.byteLength),
  ]) {
    const pdf = file(view);
    const source = new PdfSource("file:///paper.pdf", pdf.files, {
      changed: () => undefined,
      failed: () => undefined,
    });
    const read = await source.read();
    assert.equal(read!.data.byteLength, body.byteLength);
    assert.deepEqual(new Uint8Array(read!.data), body);
    assert.equal(read!.sha256, sha256Of(body));
    source.dispose();
  }
});
