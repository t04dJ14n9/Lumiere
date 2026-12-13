import { markText, editFields } from "./support/annotation-edit";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { AnnotationCapability } from "@embedpdf/react/annotation";
import type { DocumentsCapability } from "@embedpdf/react/runtime";
import { StoreSession } from "../../src/webview/annotation-store-session";
import { PdfViewerPanel } from "../../src/host/viewer/panel";
import type { PdfFiles, PdfWebview } from "../../src/shared/host";
import type { HostMessage } from "../../src/shared/messages";
import { parseViewSettings } from "../../src/shared/view-settings";
import { viewerOpensEachLoad } from "./support/open-viewer";

const INITIAL = new Uint8Array([37, 80, 68, 70]); // %PDF
const INITIAL_SHA = createHash("sha256").update(INITIAL).digest("hex");

/** The viewer as the tests see it: its rewrite event, which the panel keeps protected. */
class RewriteProbe extends PdfViewerPanel {
  readonly onRewritten = this.annotations.rewritten.event;

  /** Same hook the Save-into-PDF confirm uses on the VS Code panel. */
  deferFileChanges(): void {
    this.openSaveConfirmation();
  }

  /** Open the Save confirmation; the returned action is its affirmative answer. */
  openSaveConfirmation(): () => void {
    return this.annotations.openSaveConfirmation();
  }

  /** Same hook the conflict dialog's handler uses on the VS Code panel. */
  dismissAnnotationConflict(): void {
    this.annotations.dismissConflict();
  }
}

/** Production's conflict handler always dismisses in a finally after Keep mine. */
async function keepMineThenDismiss(
  panel: RewriteProbe,
  conflict: { data: ArrayBuffer; load: number; write: number },
): Promise<void> {
  try {
    await panel.keepMine(conflict);
  } finally {
    panel.dismissAnnotationConflict();
  }
}

function open(
  files: Partial<PdfFiles> = {},
  options: {
    atomicWrite?: "default" | "none";
    /** The viewer cannot open the PDF (damaged, locked): it never reports a view. */
    viewer?: "opens" | "cannot-open";
  } = {},
) {
  const posted: HostMessage[] = [];
  const errors: string[] = [];
  let receive: ((message: unknown) => unknown) | undefined;
  let watchCb: (() => void) | undefined;
  let writes = 0;
  const viewerOpens = viewerOpensEachLoad((message) => receive?.(message));
  const webview: PdfWebview = {
    cspSource: "'self'",
    asset: (name) => `/lumiere/pdf/viewer/${name}`,
    setHTML: () => undefined,
    post: (message) => {
      posted.push(message);
      if (options.viewer !== "cannot-open") {
        viewerOpens(message);
      }
    },
    onMessage: (listener) => {
      receive = listener;
      return () => {
        receive = undefined;
      };
    },
    deliver: (bytes, load) => ({
      url: `/lumiere/pdf/bytes?panel=p&load=${load}`,
    }),
  };
  let disk = INITIAL;
  const panel = new RewriteProbe(
    "file:///papers/paper.pdf",
    webview,
    {
      files: {
        read: async () => disk,
        watch: (_uri, onChange) => {
          watchCb = onChange;
          return () => {
            watchCb = undefined;
          };
        },
        displayPath: () => "papers/paper.pdf",
        hash: async () => createHash("sha256").update(disk).digest("hex"),
        ...(options.atomicWrite === "none"
          ? {}
          : {
              writeAtomic: async (_uri, bytes) => {
                writes += 1;
                disk = new Uint8Array(bytes);
                return {
                  sha256: createHash("sha256").update(disk).digest("hex"),
                };
              },
            }),
        ...files,
      },
      error: (message) => errors.push(message),
      openExternal: async () => undefined,
      refocus: () => undefined,
    },
    {
      toolbar: { mode: "chrome", dock: "bottom" },
      settings: parseViewSettings({}),
      position: undefined,
      savePosition: () => undefined,
      route: async () => undefined,
    },
  );
  return {
    panel,
    posted,
    errors,
    writes: () => writes,
    triggerWatch: () => watchCb?.(),
    receive: (message: unknown) => receive?.(message),
    /** A save the viewer sends because Save into This PDF asked for it. */
    saveAsked: (message: unknown) => {
      panel.writeAnnotations("pdf");
      return receive?.(message);
    },
  };
}

test("the watcher delivers a replacement after an oversized export answers Save", async () => {
  let disk = INITIAL;
  const { panel, posted, receive, triggerWatch, writes } = open({
    read: async () => disk,
  });
  const handled = gate();
  const session = new StoreSession(
    { export: async () => ({ items: [] }) } as unknown as AnnotationCapability,
    {
      loadState: () => ({ load: 1, sha256: INITIAL_SHA }),
      keepStoreText: () => undefined,
      post: (message) =>
        void Promise.resolve(receive(message)).then(handled.release),
    },
  );
  await receive({ type: "ready", mac: false });
  panel.openSaveConfirmation()();
  assert.equal(posted.at(-1)?.type, "annotationWrite");
  session.restore(true);
  session.writePdf(
    {
      download: async () => new Uint8Array(512_000_001),
    } as unknown as DocumentsCapability,
    "pdf",
  );
  await handled.wait;
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  assert.equal(writes(), 0);
});

test("annotationSave overwrites and suppresses watcher reload", async () => {
  const { posted, receive, writes, triggerWatch, saveAsked } = open();
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  assert.equal(load.sha256, INITIAL_SHA);

  const next = new Uint8Array([37, 80, 68, 70, 45, 97]); // %PDF-a
  const before = posted.length;
  await saveAsked({
    type: "annotationSave",
    write: 7,
    load: load.load,
    baseSha256: INITIAL_SHA,
    data: next.buffer.slice(next.byteOffset, next.byteOffset + next.byteLength),
  });
  assert.equal(writes(), 1);
  const result = posted
    .slice(before)
    .find((m) => m.type === "annotationSaveResult");
  assert.ok(result && result.type === "annotationSaveResult" && result.ok);
  // The result names the viewer's write, which settles only what it took.
  assert.equal(result.write, 7);
  const loadsBeforeWatch = posted.filter((m) => m.type === "load").length;
  triggerWatch();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    loadsBeforeWatch,
    "self-write must not reload the viewer",
  );
});

test("a PDF write reports the rewrite after its result, with the hash it replaced", async () => {
  const { panel, posted, receive, saveAsked } = open();
  const rewrites: {
    change: { from: string; to: string };
    resultFirst: boolean;
  }[] = [];
  panel.onRewritten((change) => {
    rewrites.push({
      change,
      resultFirst: posted.some(
        (m) => m.type === "annotationSaveResult" && m.ok,
      ),
    });
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  const next = bytesOf(97);
  const to = createHash("sha256").update(next).digest("hex");
  assert.equal(panel.sha256, INITIAL_SHA);
  await saveAsked(save(load.load, INITIAL_SHA, next));
  assert.equal(panel.sha256, to);
  assert.deepEqual(rewrites, [
    {
      change: {
        from: INITIAL_SHA,
        to,
      },
      resultFirst: true,
    },
  ]);
});

test("a PDF write that fails reports no rewrite", async () => {
  const { panel, posted, receive, saveAsked } = open({
    writeAtomic: async () => {
      throw new Error("disk full");
    },
  });
  const rewrites: unknown[] = [];
  panel.onRewritten((change) => rewrites.push(change));
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await saveAsked(save(load.load, INITIAL_SHA, bytesOf(97)));
  assert.deepEqual(rewrites, []);
});

test("a save for a load the viewer no longer has gets one failed result and writes nothing", async () => {
  const { posted, receive, writes } = open();
  await receive({ type: "ready", mac: false });
  const before = posted.length;
  await receive(save(999, INITIAL_SHA, bytesOf(97)));
  assert.equal(writes(), 0);
  const results = posted
    .slice(before)
    .filter((m) => m.type === "annotationSaveResult");
  assert.equal(results.length, 1);
  const [result] = results;
  assert.ok(result && result.type === "annotationSaveResult" && !result.ok);
  assert.equal(result.load, 999);
  assert.equal(result.write, 1);
});

const bytesOf = (...values: number[]) =>
  new Uint8Array([37, 80, 68, 70, ...values]);
const save = (load: number, base: string, data: Uint8Array) => ({
  type: "annotationSave",
  write: 1,
  load,
  baseSha256: base,
  data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
});

test("a second save sent before the first one's result is no conflict", async () => {
  const { posted, receive, panel, writes, saveAsked } = open();
  const conflicts: unknown[] = [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  // The viewer still names the file as loaded: the first result is on its way.
  await saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  await saveAsked(save(load.load, INITIAL_SHA, bytesOf(1, 2)));
  assert.equal(conflicts.length, 0);
  assert.equal(writes(), 2);
  const results = posted.filter((m) => m.type === "annotationSaveResult");
  assert.deepEqual(
    results.map((m) => m.type === "annotationSaveResult" && m.ok),
    [true, true],
  );
});

test("overlapping saves reach the disk in the order the viewer sent them", async () => {
  let disk = INITIAL;
  let firstHash = true;
  const { posted, receive, saveAsked } = open({
    read: async () => disk,
    hash: async () => {
      // The first save's check of the disk is the slow one.
      if (firstHash) {
        firstHash = false;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      return createHash("sha256").update(disk).digest("hex");
    },
    writeAtomic: async (_uri, bytes) => {
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  const first = saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  const second = saveAsked(save(load.load, INITIAL_SHA, bytesOf(1, 2)));
  await Promise.all([first, second]);
  assert.deepEqual([...disk], [...bytesOf(1, 2)]);
});

test("Keep mine that cannot write reports the failure as a save does", async () => {
  const { posted, receive, panel, errors } = open({
    writeAtomic: async () => {
      throw new Error("EACCES: permission denied");
    },
  });
  const failed: unknown[] = [];
  panel.onAnnotationSaveFailed((message) => failed.push(message));
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await assert.doesNotReject(
    panel.keepMine({ data: new ArrayBuffer(4), load: load.load, write: 1 }),
  );
  assert.equal(failed.length, 1);
  assert.match(errors.at(-1) ?? "", /EACCES/);
  const result = posted.filter((m) => m.type === "annotationSaveResult").at(-1);
  assert.ok(result && result.type === "annotationSaveResult" && !result.ok);
});

test("Retry after a failed write into the PDF asks for the PDF write again", async () => {
  const { posted, receive, panel, saveAsked } = open({
    writeAtomic: async () => {
      throw new Error("EACCES: permission denied");
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  panel.postAnnotationRetry();
  assert.deepEqual(posted.at(-1), {
    type: "annotationWrite",
    load: load.load,
    to: "pdf",
  });
});

test("Retry without retained bytes cannot export and overwrite a replacement PDF", async () => {
  let disk = INITIAL;
  let writable = false;
  const { panel, posted, receive, saveAsked, triggerWatch } = open({
    read: async () => disk,
    hash: async () => hashOf(disk),
    writeAtomic: async (_uri, bytes) => {
      if (!writable) {
        throw new Error("read-only");
      }
      disk = new Uint8Array(bytes);
      return { sha256: hashOf(disk) };
    },
  });
  await receive({ type: "ready", mac: false });
  await saveAsked(save(1, INITIAL_SHA, bytesOf(1)));
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  writable = true;
  const before = posted.length;
  panel.postAnnotationRetry();
  const request = posted
    .slice(before)
    .find((m) => m.type === "annotationWrite");
  if (request) {
    await receive(save(request.load, hashOf(disk), bytesOf(9, 2)));
  }
  assert.deepEqual(disk, bytesOf(9), "Retry was offered for the previous load");
});

test("Retry after the viewer could not make the PDF it was asked for asks for the PDF again, and after a failed annotation file save does not", async () => {
  const { posted, receive, panel } = open();
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  panel.writeAnnotations("pdf");
  await receive({
    type: "annotationWriteFailed",
    load: load.load,
    message: "no engine",
  });
  panel.postAnnotationRetry();
  assert.deepEqual(posted.at(-1), {
    type: "annotationWrite",
    load: load.load,
    to: "pdf",
  });
  await receive({
    type: "annotationSaveFailed",
    load: load.load,
    message: "disk full",
  });
  panel.postAnnotationRetry();
  assert.deepEqual(posted.at(-1), { type: "annotationRetry", load: load.load });
});

test("a PDF export failure the host did not ask for cannot make Retry write into the PDF", async () => {
  const { posted, receive, panel, writes } = open();
  const failures: string[] = [];
  panel.onAnnotationSaveFailed((message) => failures.push(message));
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  // Nobody confirmed Save into This PDF: no export was asked for.
  await receive({
    type: "annotationWriteFailed",
    load: load.load,
    message: "no engine",
  });
  assert.deepEqual(failures, []);
  panel.postAnnotationRetry();
  assert.deepEqual(posted.at(-1), { type: "annotationRetry", load: load.load });
  // Whatever Retry asked, the viewer's unasked PDF is still never written.
  await receive(save(load.load, INITIAL_SHA, bytesOf(1)));
  assert.equal(writes(), 0);
});

test("Retry after a failed Keep mine asks for the PDF write again", async () => {
  const { posted, receive, panel } = open({
    writeAtomic: async () => {
      throw new Error("EACCES: permission denied");
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await panel.keepMine({ data: new ArrayBuffer(4), load: load.load, write: 1 });
  panel.postAnnotationRetry();
  assert.deepEqual(posted.at(-1), {
    type: "annotationWrite",
    load: load.load,
    to: "pdf",
  });
});

test("Retry goes back to the annotation file once the PDF is saved", async () => {
  let failing = true;
  const { posted, receive, panel, saveAsked } = open({
    writeAtomic: async (_uri, bytes) => {
      if (failing) {
        throw new Error("EACCES: permission denied");
      }
      return { sha256: createHash("sha256").update(bytes).digest("hex") };
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  failing = false;
  await saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  panel.postAnnotationRetry();
  assert.deepEqual(posted.at(-1), { type: "annotationRetry", load: load.load });
});

test("Retry repeats the annotation file save when that failed after the PDF write", async () => {
  const { posted, receive, panel, saveAsked } = open({
    writeAtomic: async () => {
      throw new Error("EACCES: permission denied");
    },
    annotations: {
      read: async () => undefined,
      write: async () => {
        throw new Error("disk full");
      },
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  await receive({
    type: "annotationStoreSave",
    load: load.load,
    sha256: INITIAL_SHA,
    ...editFields(markText("A")),
  });
  panel.postAnnotationRetry();
  assert.deepEqual(posted.at(-1), { type: "annotationRetry", load: load.load });
});

test("annotationSave conflicts when disk hash diverges", async () => {
  let writes = 0;
  const { posted, receive, panel, saveAsked } = open({
    hash: async () => "other-disk-hash",
    writeAtomic: async () => {
      writes += 1;
      return { sha256: "unused" };
    },
  });
  const conflicts: unknown[] = [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await saveAsked({
    type: "annotationSave",
    write: 1,
    load: load.load,
    baseSha256: load.sha256,
    data: new ArrayBuffer(4),
  });
  assert.equal(writes, 0);
  assert.equal(conflicts.length, 1);
  const result = posted.find((m) => m.type === "annotationSaveResult");
  assert.ok(result && result.type === "annotationSaveResult" && !result.ok);
  if (result && result.type === "annotationSaveResult" && !result.ok) {
    assert.equal(result.reason, "conflict");
  }
});

test("annotationSave suppresses watcher that fires during writeAtomic", async () => {
  let watchCb: (() => void) | undefined;
  let wrote = 0;
  // Shared disk so mid-write hash() sees the bytes already on disk
  // (realistic: rename completed before the watcher callback).
  let disk = INITIAL;
  const { posted, receive, saveAsked } = open({
    watch: (_uri, onChange) => {
      watchCb = onChange;
      return () => {
        watchCb = undefined;
      };
    },
    // Reads see the same disk: a watched change reads the file to check it.
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      disk = new Uint8Array(bytes);
      const sha256 = createHash("sha256").update(disk).digest("hex");
      // Simulate the FS watcher firing as soon as the file is replaced,
      // before annotation-save can call acceptWrite.
      watchCb?.();
      wrote += 1;
      return { sha256 };
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  const loadsBefore = posted.filter((m) => m.type === "load").length;
  const next = new Uint8Array([37, 80, 68, 70, 45, 98]); // %PDF-b
  await saveAsked({
    type: "annotationSave",
    write: 1,
    load: load.load,
    baseSha256: INITIAL_SHA,
    data: next.buffer.slice(next.byteOffset, next.byteOffset + next.byteLength),
  });
  assert.equal(wrote, 1);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    loadsBefore,
    "mid-write watcher must not reload (expectWrite before writeAtomic)",
  );
});

test("annotationSave survives create+change watcher pair after self-write", async () => {
  const { posted, receive, writes, triggerWatch, saveAsked } = open();
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  const next = new Uint8Array([37, 80, 68, 70, 45, 99]); // %PDF-c
  await saveAsked({
    type: "annotationSave",
    write: 1,
    load: load.load,
    baseSha256: INITIAL_SHA,
    data: next.buffer.slice(next.byteOffset, next.byteOffset + next.byteLength),
  });
  assert.equal(writes(), 1);
  const loadsBefore = posted.filter((m) => m.type === "load").length;
  // Atomic rename often delivers both create and change.
  triggerWatch();
  triggerWatch();
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    loadsBefore,
    "paired watcher events must not reload after acceptWrite",
  );
});

/** Wait until the viewer has been sent `count` loads. */
async function untilLoads(posted: HostMessage[], count: number) {
  for (let i = 0; i < 200; i++) {
    if (posted.filter((m) => m.type === "load").length >= count) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`the viewer never got load ${count}`);
}

test("a save whose disk check outlasts a reload does not overwrite the file the viewer reloaded", async () => {
  let disk = INITIAL;
  let writes = 0;
  let release: (() => void) | undefined;
  let stalled = false;
  const { posted, receive, panel, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => {
      if (!stalled) {
        stalled = true;
        // The check reads the file only after another program replaced it.
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return createHash("sha256").update(disk).digest("hex");
    },
    writeAtomic: async (_uri, bytes) => {
      writes += 1;
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
  });
  const conflicts: unknown[] = [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  const saving = saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  release?.();
  await saving;
  assert.equal(writes, 0);
  assert.deepEqual([...disk], [...bytesOf(9)]);
  assert.equal(conflicts.length, 0);
});

test("a save whose disk check read the old file before a reload does not overwrite the reloaded file", async () => {
  let disk = INITIAL;
  let writes = 0;
  let release: (() => void) | undefined;
  let stalled = false;
  const { posted, receive, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => {
      const hash = createHash("sha256").update(disk).digest("hex");
      if (!stalled) {
        stalled = true;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return hash;
    },
    writeAtomic: async (_uri, bytes) => {
      writes += 1;
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  const saving = saveAsked(save(load.load, INITIAL_SHA, bytesOf(1)));
  // Another program replaces the file once the check has read the old one.
  while (!stalled) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  release?.();
  await saving;
  assert.equal(writes, 0);
  assert.deepEqual([...disk], [...bytesOf(9)]);
});

test("a PDF write the viewer sends without Save into This PDF is refused", async () => {
  const { panel, posted, receive, writes, errors } = open();
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  // An untrusted viewer sends the PDF unasked.
  await receive(save(load.load, INITIAL_SHA, bytesOf(1)));
  assert.equal(writes(), 0);
  assert.match(errors.at(-1) ?? "", /not asked/u);
  // Asked once, it writes once; the request is used up.
  panel.writeAnnotations("pdf");
  await receive(save(load.load, INITIAL_SHA, bytesOf(1)));
  await receive(save(load.load, INITIAL_SHA, bytesOf(1, 2)));
  assert.equal(writes(), 1);
  // A copy is no request to write the PDF.
  panel.writeAnnotations("copy");
  await receive(save(load.load, INITIAL_SHA, bytesOf(1, 2, 3)));
  assert.equal(writes(), 1);
});

test("a save after a failed reload never writes over bytes another reload read but has not sent", async () => {
  const CHANGED = new Uint8Array([37, 80, 68, 70, 45, 98]); // %PDF-b
  let disk = INITIAL;
  let readFails = false;
  let holdStore = false;
  const heldStore: Array<() => void> = [];
  let wrote = 0;
  const { posted, receive, panel, saveAsked } = open({
    read: async () => {
      if (readFails) {
        throw new Error("EIO");
      }
      return disk;
    },
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      wrote++;
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
    annotations: {
      read: async () => {
        if (holdStore) {
          await new Promise<void>((resolve) => heldStore.push(resolve));
        }
        return undefined;
      },
      write: async () => undefined,
    },
  });
  await receive({ type: "ready", mac: false });
  const shown = posted.find((m) => m.type === "load");
  assert.ok(shown && shown.type === "load");

  // Another program changes the file; a reload reads it and waits on the store.
  disk = CHANGED;
  holdStore = true;
  const reading = panel.reloadFromDisk();
  for (let i = 0; i < 200 && heldStore.length === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(heldStore.length, 1);
  // A second reload cannot read the file at all.
  readFails = true;
  await panel.reloadFromDisk();
  readFails = false;

  // The viewer, still on the first bytes, saves into the PDF.
  await saveAsked({
    type: "annotationSave",
    write: 1,
    load: shown.load,
    baseSha256: INITIAL_SHA,
    data: new Uint8Array([37, 80, 68, 70, 45, 97]).buffer,
  });
  assert.equal(wrote, 0);
  assert.deepEqual([...disk], [...CHANGED]);
  heldStore[0]!();
  await reading;
});

test("a save for a load a reload has replaced is answered with a failed result", async () => {
  let disk = INITIAL;
  const { posted, receive, triggerWatch, saveAsked } = open({
    read: async () => disk,
  });
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  const before = posted.length;
  await saveAsked(save(first.load, INITIAL_SHA, bytesOf(1)));
  const result = posted
    .slice(before)
    .find((m) => m.type === "annotationSaveResult");
  assert.ok(result && result.type === "annotationSaveResult" && !result.ok);
  assert.equal(result.load, first.load);
  assert.equal(result.write, 1);
  assert.equal(result.reason, "error");
});

test("a save whose disk check outlasts a reload is answered with a failed result", async () => {
  let disk = INITIAL;
  let release: (() => void) | undefined;
  let stalled = false;
  const { posted, receive, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => {
      if (!stalled) {
        stalled = true;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return createHash("sha256").update(disk).digest("hex");
    },
  });
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  const saving = saveAsked(save(first.load, INITIAL_SHA, bytesOf(1)));
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  release?.();
  await saving;
  const result = posted.find((m) => m.type === "annotationSaveResult");
  assert.ok(result && result.type === "annotationSaveResult" && !result.ok);
  assert.equal(result.load, first.load);
  assert.equal(result.reason, "error");
});

test("Keep mine still writes after the watcher reload would have started (#980)", async () => {
  let disk = INITIAL;
  let writes = 0;
  const { posted, receive, panel, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      writes += 1;
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
  });
  const conflicts: Array<{ data: ArrayBuffer; load: number; write: number }> =
    [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  const annotated = bytesOf(1);
  disk = bytesOf(9);
  await saveAsked(save(first.load, INITIAL_SHA, annotated));
  assert.equal(conflicts.length, 1);
  assert.equal(writes, 0);

  const loadsBefore = posted.filter((m) => m.type === "load").length;
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    loadsBefore,
    "the conflict dialog must hold the automatic reload",
  );

  await keepMineThenDismiss(panel, conflicts[0]!);
  assert.equal(writes, 1);
  assert.deepEqual([...disk], [...annotated]);
  const result = posted.filter((m) => m.type === "annotationSaveResult").at(-1);
  assert.ok(result && result.type === "annotationSaveResult" && result.ok);

  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    loadsBefore,
    "Keep mine's self-write must not reload a still-current load",
  );
  assert.deepEqual([...disk], [...annotated]);
});

test("Keep mine after a completed auto-reload still overwrites and shows the kept PDF", async () => {
  let disk = INITIAL;
  let writes = 0;
  const { posted, receive, panel, triggerWatch } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      writes += 1;
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
  });
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  const annotated = bytesOf(1);
  const annotatedSha = createHash("sha256").update(annotated).digest("hex");
  await keepMineThenDismiss(panel, {
    data: annotated.buffer.slice(
      annotated.byteOffset,
      annotated.byteOffset + annotated.byteLength,
    ),
    load: first.load,
    write: 1,
  });
  assert.equal(writes, 1);
  assert.deepEqual([...disk], [...annotated]);
  await untilLoads(posted, 3);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(last.sha256, annotatedSha);
});

test("Keep mine after a reload replaced the load moves the bookmarks from the bytes the conflict was found on", async () => {
  let disk = INITIAL;
  const annotated = bytesOf(1);
  const annotatedSha = createHash("sha256").update(annotated).digest("hex");
  const { posted, receive, panel, saveAsked } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
  });
  const conflicts: Array<{ data: ArrayBuffer; load: number; write: number }> =
    [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  const rewrites: { from: string; to: string }[] = [];
  panel.onRewritten((change) => rewrites.push(change));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  await saveAsked(save(first.load, INITIAL_SHA, annotated));
  assert.equal(conflicts.length, 1);
  // The viewer is given the other program's file while the dialog is open.
  await panel.reloadFromDisk();
  await keepMineThenDismiss(panel, conflicts[0]!);
  assert.deepEqual([...disk], [...annotated]);
  assert.deepEqual(
    rewrites,
    [{ from: INITIAL_SHA, to: annotatedSha }],
    "the kept PDF is the one the conflict was found on: its bookmarks, not the reload's, go with it",
  );
});

test("dismissing the conflict dialog applies the held automatic reload", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch, saveAsked, writes } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
  });
  panel.onAnnotationConflict(() => undefined);
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  await saveAsked(save(first.load, INITIAL_SHA, bytesOf(1)));
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(posted.filter((m) => m.type === "load").length, 1);
  panel.dismissAnnotationConflict();
  await untilLoads(posted, 2);
  assert.equal(writes(), 0);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(last.sha256, createHash("sha256").update(disk).digest("hex"));
});

test("Reload on a conflict still loads the disk file after a held watcher change", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch, saveAsked, writes } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
  });
  panel.onAnnotationConflict(() => undefined);
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  await saveAsked(save(first.load, INITIAL_SHA, bytesOf(1)));
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  try {
    await panel.reloadFromDisk();
  } finally {
    panel.dismissAnnotationConflict();
  }
  await untilLoads(posted, 2);
  assert.equal(writes(), 0);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(last.sha256, createHash("sha256").update(disk).digest("hex"));
});

test("Keep mine without writeAtomic reports the error instead of no-op", async () => {
  const { posted, receive, panel, errors } = open({}, { atomicWrite: "none" });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  await keepMineThenDismiss(panel, {
    data: new ArrayBuffer(4),
    load: load.load,
    write: 1,
  });
  assert.match(errors.at(-1) ?? "", /cannot overwrite PDF files in place/u);
  const result = posted.filter((m) => m.type === "annotationSaveResult").at(-1);
  assert.ok(result && result.type === "annotationSaveResult" && !result.ok);
  assert.equal(result.reason, "error");
});

test("a disk change during the Save-into-PDF confirm is held so Keep mine can still run", async () => {
  let disk = INITIAL;
  let writes = 0;
  const { posted, receive, panel, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      writes += 1;
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
  });
  const conflicts: Array<{ data: ArrayBuffer; load: number; write: number }> =
    [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  const annotated = bytesOf(1);
  // The confirm is open: hold before the 150 ms watcher can reload.
  panel.deferFileChanges();
  disk = bytesOf(9);
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    1,
    "the Save-into-PDF confirm must hold the automatic reload",
  );
  await saveAsked(save(first.load, INITIAL_SHA, annotated));
  assert.equal(
    conflicts.length,
    1,
    "the confirm hold must let the conflict appear",
  );
  assert.equal(writes, 0);
  await keepMineThenDismiss(panel, conflicts[0]!);
  assert.equal(writes, 1);
  assert.deepEqual([...disk], [...annotated]);
});

test("Keep mine's reload is not replaced by an older in-flight watcher load", async () => {
  const other = bytesOf(9);
  const annotated = bytesOf(1);
  const annotatedSha = createHash("sha256").update(annotated).digest("hex");
  const otherSha = createHash("sha256").update(other).digest("hex");
  let disk = INITIAL;
  let holdStore = false;
  const heldStore: Array<() => void> = [];
  const { posted, receive, panel } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
    annotations: {
      read: async () => {
        if (holdStore) {
          await new Promise<void>((resolve) => heldStore.push(resolve));
        }
        return undefined;
      },
      write: async () => undefined,
    },
  });
  const rewrites: { from: string; to: string }[] = [];
  panel.onRewritten((change) => rewrites.push(change));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = other;
  holdStore = true;
  const inFlight = panel.reloadFromDisk();
  for (let i = 0; i < 50 && heldStore.length === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.equal(heldStore.length, 1, "the watcher load must be mid-flight");
  // The Keep mine resync must not hang on the same store hold.
  holdStore = false;
  await keepMineThenDismiss(panel, {
    data: annotated.buffer.slice(
      annotated.byteOffset,
      annotated.byteOffset + annotated.byteLength,
    ),
    load: first.load,
    write: 1,
  });
  assert.deepEqual([...disk], [...annotated]);
  const postedAfterKeep = posted.filter((m) => m.type === "load");
  assert.ok(postedAfterKeep.some((m) => m.sha256 === annotatedSha));
  heldStore[0]!();
  await inFlight;
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(
    last.sha256,
    annotatedSha,
    "an older in-flight load of the discarded file must not replace Keep mine",
  );
  assert.equal(
    posted.filter((m) => m.type === "load" && m.sha256 === otherSha).length,
    0,
    "the discarded disk bytes must never be sent after Keep mine wrote",
  );
  assert.deepEqual(
    rewrites,
    [{ from: INITIAL_SHA, to: annotatedSha }],
    "the bookmarks move from the bytes the viewer showed, not the discarded read's",
  );
});

test("Save into This PDF on a viewer that has no PDF open is refused and does not hold reloads", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch, errors } = open(
    {
      read: async () => disk,
      hash: async () => createHash("sha256").update(disk).digest("hex"),
    },
    { viewer: "cannot-open" },
  );
  await receive({ type: "ready", mac: false });
  // The confirm is open and then accepted, but the viewer never answers.
  panel.deferFileChanges();
  panel.writeAnnotations("pdf");
  assert.equal(
    posted.some((m) => m.type === "annotationWrite"),
    false,
    "a viewer without a PDF has nothing to export",
  );
  assert.equal(errors.length, 1);
  // The file is repaired on disk: its reload must reach the viewer.
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
});

test("Save into This PDF still asks a viewer that kept its PDF when a reload could not read the file", async () => {
  let readable = true;
  const { posted, receive, panel, errors } = open({
    read: async () => {
      if (!readable) {
        throw new Error("the file is gone");
      }
      return INITIAL;
    },
  });
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  readable = false;
  await panel.reloadFromDisk();
  errors.length = 0;
  // The viewer has not been sent anything else: it still shows its PDF.
  panel.writeAnnotations("pdf");
  assert.deepEqual(errors, []);
  assert.deepEqual(posted.at(-1), {
    type: "annotationWrite",
    load: first.load,
    to: "pdf",
  });
});

test("a failed Save-into-PDF export ends the confirm hold and delivers the held change", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
  });
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  panel.deferFileChanges();
  disk = bytesOf(9);
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(posted.filter((m) => m.type === "load").length, 1);
  panel.writeAnnotations("pdf");
  await receive({
    type: "annotationWriteFailed",
    load: first.load,
    message: "could not export",
  });
  await untilLoads(posted, 2);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(last.sha256, createHash("sha256").update(disk).digest("hex"));
});

test("a failed Save-into-PDF export is still reported to the reader when a disk change was held and is delivered with it", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch, errors } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
  });
  const failures: string[] = [];
  panel.onAnnotationSaveFailed((message) => failures.push(message));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  panel.deferFileChanges();
  disk = bytesOf(9);
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  panel.writeAnnotations("pdf");
  await receive({
    type: "annotationWriteFailed",
    load: first.load,
    message: "could not export",
  });
  // The held change starts a reload, which must not make the failure stale.
  assert.deepEqual(failures, ["could not export"]);
  assert.ok(errors.some((message) => /could not export/u.test(message)));
  await untilLoads(posted, 2);
});

test("a failed annotation file save does not end a conflict dialog's hold", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
  });
  panel.onAnnotationConflict(() => undefined);
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  await saveAsked(save(first.load, INITIAL_SHA, bytesOf(1)));
  triggerWatch();
  await receive({
    type: "annotationSaveFailed",
    load: first.load,
    message: "could not save the annotation file",
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    1,
    "only a failed PDF export ends the hold, not the conflict dialog's",
  );
  panel.dismissAnnotationConflict();
});

test("a rebuilt viewer ends the confirm hold of a Save-into-PDF it will never answer", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
  });
  await receive({ type: "ready", mac: false });
  panel.deferFileChanges();
  panel.writeAnnotations("pdf");
  // The page was rebuilt before it answered: its new load drops the request.
  await receive({ type: "ready", mac: false });
  assert.equal(posted.filter((m) => m.type === "load").length, 2);
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 3);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(last.sha256, createHash("sha256").update(disk).digest("hex"));
});

test("a newer reload whose read fails does not strand the viewer on the older load that read", async () => {
  let disk = INITIAL;
  let failReads = false;
  const heldStore: Array<() => void> = [];
  let holdStore = false;
  const { posted, receive, panel } = open({
    read: async () => {
      if (failReads) {
        throw new Error("the file is gone");
      }
      return disk;
    },
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    annotations: {
      read: async () => {
        if (holdStore) {
          await new Promise<void>((resolve) => heldStore.push(resolve));
        }
        return undefined;
      },
      write: async () => undefined,
    },
  });
  await receive({ type: "ready", mac: false });
  disk = bytesOf(9);
  holdStore = true;
  const older = panel.reloadFromDisk();
  for (let i = 0; i < 50 && heldStore.length === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.equal(heldStore.length, 1, "the older load must have read the file");
  holdStore = false;
  failReads = true;
  await panel.reloadFromDisk();
  heldStore[0]!();
  await older;
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(
    last.sha256,
    createHash("sha256").update(disk).digest("hex"),
    "the older load that read the file still shows it",
  );
});

test("a failed annotation file save leaves the PDF write that was asked for, and its hold, as they were", async () => {
  let disk = INITIAL;
  const { posted, receive, panel, triggerWatch, errors } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
  });
  const conflicts: unknown[] = [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  panel.deferFileChanges();
  disk = bytesOf(9);
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 200));
  panel.writeAnnotations("pdf");
  await receive({
    type: "annotationSaveFailed",
    load: first.load,
    message: "could not save the annotation file",
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(
    posted.filter((m) => m.type === "load").length,
    1,
    "the annotation file's failure is not the PDF's: the hold stays",
  );
  await receive(save(first.load, INITIAL_SHA, bytesOf(1)));
  assert.equal(
    conflicts.length,
    1,
    "the PDF write that was asked for is taken",
  );
  assert.equal(
    errors.filter((message) => /not asked to/u.test(message)).length,
    0,
  );
  panel.dismissAnnotationConflict();
});

test("a failed PDF export answers its own request: a PDF sent after it unasked is refused", async () => {
  const { posted, receive, panel, errors, writes } = open();
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  panel.writeAnnotations("pdf");
  await receive({
    type: "annotationWriteFailed",
    load: first.load,
    message: "could not export",
  });
  await receive(save(first.load, INITIAL_SHA, bytesOf(1)));
  assert.equal(writes(), 0);
  assert.ok(errors.some((message) => /not asked to/u.test(message)));
});

/** A watcher load of the file other.pdf, held in the annotation store read, and Keep mine over it. */
function keepMineOverAWatcherLoad(options: { resyncFails: boolean }) {
  const other = bytesOf(9);
  const annotated = bytesOf(1);
  let disk = INITIAL;
  let failReads = false;
  let holdStore = false;
  const heldStore: Array<() => void> = [];
  const storeWrites: Array<string | undefined> = [];
  const watching = new Set<string>();
  const opened = open({
    read: async () => {
      if (failReads) {
        throw new Error("the file is gone");
      }
      return disk;
    },
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      disk = new Uint8Array(bytes);
      return { sha256: createHash("sha256").update(disk).digest("hex") };
    },
    annotations: {
      read: async () => {
        if (holdStore) {
          await new Promise<void>((resolve) => heldStore.push(resolve));
        }
        return undefined;
      },
      write: async (_uri, _sha256, text) => {
        storeWrites.push(text);
      },
      watch: (_uri, sha256) => {
        watching.add(sha256);
        return () => watching.delete(sha256);
      },
    },
  });
  return {
    ...opened,
    storeWrites,
    watching,
    annotated,
    otherSha: createHash("sha256").update(other).digest("hex"),
    annotatedSha: createHash("sha256").update(annotated).digest("hex"),
    /** Start the watcher load that reads the other file, and wait for it to reach the store read. */
    async startWatcherLoad(): Promise<{ inFlight: Promise<void> }> {
      await opened.receive({ type: "ready", mac: false });
      disk = other;
      holdStore = true;
      const inFlight = opened.panel.reloadFromDisk();
      for (let i = 0; i < 50 && heldStore.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      assert.equal(heldStore.length, 1, "the watcher load must be mid-flight");
      holdStore = false;
      failReads = options.resyncFails;
      return { inFlight };
    },
    releaseWatcherLoad: () => heldStore[0]!(),
    setDisk: (next: Uint8Array<ArrayBuffer>) => {
      disk = next;
    },
  };
}

const bufferOf = (bytes: Uint8Array) => new Uint8Array(bytes).buffer;

const hashOf = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  return { wait, release };
}

async function saveAcrossWatcherNotification(waitForBytes: boolean) {
  let disk = INITIAL;
  const checking = gate();
  const checked = gate();
  const watched = gate();
  const { panel, posted, receive, writes, triggerWatch } = open({
    hash: async () => {
      const snapshot = hashOf(disk);
      checking.release();
      await checked.wait;
      return snapshot;
    },
    read: async () => {
      if (disk !== INITIAL) {
        watched.release();
      }
      return disk;
    },
  });
  const conflicts: unknown[] = [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  panel.openSaveConfirmation()();
  const saving = receive(save(1, INITIAL_SHA, bytesOf(1)));
  await checking.wait;
  disk = bytesOf(9);
  triggerWatch();
  if (waitForBytes) {
    await watched.wait;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  checked.release();
  await saving;
  assert.equal(writes(), 0);
  assert.ok(
    conflicts.length === 1 ||
      posted.filter((m) => m.type === "load").length === 2,
  );
  panel.dispose();
}

test("Save leaves a replacement alone when the watcher read it after the disk check took its snapshot", () =>
  saveAcrossWatcherNotification(true));

test("Save leaves a replacement alone while its watcher notification is still debouncing", () =>
  saveAcrossWatcherNotification(false));

test("Save confirmation on A never authorizes B when a pending watcher load finishes under the dialog", async () => {
  let disk = INITIAL;
  const reading = gate();
  const sidecar = gate();
  const { panel, posted, receive, writes, triggerWatch } = open({
    read: async () => disk,
    hash: async () => hashOf(disk),
    annotations: {
      read: async () => {
        if (disk !== INITIAL) {
          reading.release();
          await sidecar.wait;
        }
        return undefined;
      },
      write: async () => undefined,
    },
  });
  await receive({ type: "ready", mac: false });
  disk = bytesOf(9);
  triggerWatch();
  await reading.wait;
  const confirm = panel.openSaveConfirmation();
  sidecar.release();
  await untilLoads(posted, 2);
  confirm();
  const request = posted.find((m) => m.type === "annotationWrite");
  if (request) {
    await receive(save(request.load, hashOf(disk), bytesOf(9, 1)));
  }
  assert.equal(writes(), 0);
  assert.equal(
    request,
    undefined,
    "do not ask the replacement viewer to export",
  );
});

test("an unrequested or stale save cannot dismiss an open Save confirmation", async () => {
  let disk = INITIAL;
  const watched = gate();
  const { panel, posted, receive, triggerWatch } = open({
    read: async () => {
      if (disk !== INITIAL) {
        watched.release();
      }
      return disk;
    },
  });
  await receive({ type: "ready", mac: false });
  panel.openSaveConfirmation();
  disk = bytesOf(9);
  triggerWatch();
  await watched.wait;
  await new Promise<void>((resolve) => setImmediate(resolve));
  for (const load of [999, 1]) {
    await receive(save(load, INITIAL_SHA, bytesOf(1)));
  }
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(posted.filter((m) => m.type === "load").length, 1);
  panel.dismissAnnotationConflict();
  await untilLoads(posted, 2);
});

test("Keep mine resync shows the disk even if a PDF byte read spans the rename", async () => {
  let disk = INITIAL;
  const reading = gate();
  const oldBytes = gate();
  const other = bytesOf(9);
  const { panel, posted, receive, saveAsked } = open({
    read: async () => {
      const snapshot = disk;
      if (snapshot === other) {
        reading.release();
        await oldBytes.wait;
      }
      return snapshot;
    },
    hash: async () => hashOf(disk),
    writeAtomic: async (_uri, bytes) => {
      disk = new Uint8Array(bytes);
      return { sha256: hashOf(disk) };
    },
  });
  const conflicts: Parameters<typeof panel.keepMine>[0][] = [];
  panel.onAnnotationConflict((c) => conflicts.push(c));
  await receive({ type: "ready", mac: false });
  disk = other;
  await saveAsked(save(1, INITIAL_SHA, bytesOf(1)));
  const loading = panel.reloadFromDisk();
  await reading.wait;
  const keeping = keepMineThenDismiss(panel, conflicts[0]!);
  await new Promise<void>((resolve) => setImmediate(resolve));
  oldBytes.release();
  await Promise.all([loading, keeping]);
  assert.deepEqual(disk, bytesOf(1), "Keep mine must have replaced the file");
  assert.equal(
    posted.filter((m) => m.type === "load").at(-1)?.sha256,
    hashOf(disk),
  );
});

test("a rebuilt viewer whose initial read fails receives the next readable revision", async () => {
  let disk: Uint8Array | undefined = INITIAL;
  const { panel, posted, receive, triggerWatch, errors } = open({
    read: async () => {
      if (!disk) {
        throw new Error("unreadable");
      }
      return disk;
    },
  });
  await receive({ type: "ready", mac: false });
  panel.openSaveConfirmation()();
  assert.equal(posted.at(-1)?.type, "annotationWrite");
  disk = undefined;
  await receive({ type: "ready", mac: false });
  assert.match(errors.at(-1) ?? "", /unreadable/u);
  disk = bytesOf(9);
  triggerWatch();
  await untilLoads(posted, 2);
  assert.equal(
    posted.filter((m) => m.type === "load").at(-1)?.sha256,
    hashOf(disk),
  );
});

test("a rebuilt viewer owns neither the previous export request nor its already-shown bytes", async () => {
  let readable = true;
  const { panel, posted, receive, writes, triggerWatch } = open({
    read: async () => {
      if (!readable) {
        throw new Error("unreadable");
      }
      return INITIAL;
    },
  });
  await receive({ type: "ready", mac: false });
  panel.openSaveConfirmation()();
  readable = false;
  await receive({ type: "ready", mac: false });
  await receive(save(1, INITIAL_SHA, bytesOf(1)));
  assert.equal(writes(), 0, "the dead page's export cannot write");
  panel.openSaveConfirmation()();
  assert.equal(posted.filter((m) => m.type === "annotationWrite").length, 1);
  readable = true;
  triggerWatch();
  await untilLoads(posted, 2);
  assert.equal(
    posted.filter((m) => m.type === "load").at(-1)?.sha256,
    INITIAL_SHA,
  );
});

test("Keep mine's resync that fails still wins over the older watcher load", async () => {
  const run = keepMineOverAWatcherLoad({ resyncFails: true });
  const { posted, panel, annotated, otherSha } = run;
  const { inFlight } = await run.startWatcherLoad();
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  await keepMineThenDismiss(panel, {
    data: bufferOf(annotated),
    load: first.load,
    write: 1,
  });
  // The viewer goes on with the load it has, without waiting for the older
  // load that is still reading.
  await run.saveAsked(save(first.load, run.annotatedSha, bytesOf(2)));
  const result = posted.filter((m) => m.type === "annotationSaveResult").at(-1);
  assert.ok(result && result.type === "annotationSaveResult" && result.ok);
  run.releaseWatcherLoad();
  await inFlight;
  assert.equal(
    posted.filter((m) => m.type === "load" && m.sha256 === otherSha).length,
    0,
    "the bytes Keep mine overwrote must not be sent, whether or not its resync read",
  );
});

test("a read that fails after it superseded a finished one leaves the bytes the viewer was sent as the file's known hash", async () => {
  let disk = INITIAL;
  let holdStore = false;
  let failNextRead = false;
  const heldStore: Array<() => void> = [];
  const failGates: Array<() => void> = [];
  const { posted, receive, panel, triggerWatch } = open({
    read: async () => {
      if (failNextRead) {
        failNextRead = false;
        await new Promise<void>((resolve) => failGates.push(resolve));
        throw new Error("the file is gone");
      }
      return disk;
    },
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    annotations: {
      read: async () => {
        if (holdStore) {
          await new Promise<void>((resolve) => heldStore.push(resolve));
        }
        return undefined;
      },
      write: async () => undefined,
    },
  });
  await receive({ type: "ready", mac: false });
  const waitFor = async (done: () => boolean) => {
    for (let i = 0; i < 100 && !done(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    assert.ok(done());
  };
  // Reload A has read the new bytes and waits for their annotations.
  const other = bytesOf(9);
  disk = other;
  holdStore = true;
  const older = panel.reloadFromDisk();
  await waitFor(() => heldStore.length === 1);
  // Reload B begins and is still reading the file when A is done.
  holdStore = false;
  failNextRead = true;
  const newer = panel.reloadFromDisk();
  await waitFor(() => failGates.length === 1);
  heldStore[0]!();
  await older;
  // B then fails: the viewer goes on with the bytes it was sent.
  failGates[0]!();
  await newer;
  assert.equal(posted.filter((m) => m.type === "load").length, 1);
  assert.equal(
    panel.sha256,
    INITIAL_SHA,
    "the hash of bytes the viewer never received is not the one it has",
  );
  // The file is touched again: it is not the viewer's bytes, so it is shown.
  triggerWatch();
  await untilLoads(posted, 2);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(last.sha256, createHash("sha256").update(other).digest("hex"));
});

test("a reload that is sent does not leave the viewer loading until an older load it dropped is done", async () => {
  const run = keepMineOverAWatcherLoad({ resyncFails: false });
  const { posted, panel } = run;
  const { inFlight } = await run.startWatcherLoad();
  // The file changed again; this load reads it and is sent first.
  const newer = bytesOf(5);
  run.setDisk(newer);
  await panel.reloadFromDisk();
  const newest = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(newest && newest.type === "load");
  await run.saveAsked(
    save(
      newest.load,
      createHash("sha256").update(newer).digest("hex"),
      bytesOf(2),
    ),
  );
  const result = posted.filter((m) => m.type === "annotationSaveResult").at(-1);
  assert.ok(result && result.type === "annotationSaveResult" && result.ok);
  run.releaseWatcherLoad();
  await inFlight;
  assert.equal(posted.filter((m) => m.type === "load").at(-1), newest);
});

test("after Keep mine's resync posts, the viewer is current without waiting for the older load it dropped", async () => {
  const run = keepMineOverAWatcherLoad({ resyncFails: false });
  const { posted, panel, annotated, annotatedSha } = run;
  const { inFlight } = await run.startWatcherLoad();
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  await keepMineThenDismiss(panel, {
    data: bufferOf(annotated),
    load: first.load,
    write: 1,
  });
  const resynced = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(resynced && resynced.type === "load");
  assert.equal(resynced.sha256, annotatedSha);
  // The older load is still in the store read, and must not hold the viewer back.
  await run.saveAsked(save(resynced.load, annotatedSha, bytesOf(2)));
  const result = posted.filter((m) => m.type === "annotationSaveResult").at(-1);
  assert.ok(result && result.type === "annotationSaveResult" && result.ok);
  run.releaseWatcherLoad();
  await inFlight;
});

test("a mark saved to the annotation file on Keep mine's resync load is written while the older load it dropped is still reading", async () => {
  const run = keepMineOverAWatcherLoad({ resyncFails: false });
  const { posted, panel, annotated, annotatedSha } = run;
  const { inFlight } = await run.startWatcherLoad();
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  await keepMineThenDismiss(panel, {
    data: bufferOf(annotated),
    load: first.load,
    write: 1,
  });
  const resynced = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(resynced && resynced.type === "load");
  assert.equal(resynced.sha256, annotatedSha);
  // The older load never sends, so its read cannot come too late for anything
  // this viewer shows: the mark is kept, not dropped in silence.
  await run.receive({
    type: "annotationStoreSave",
    load: resynced.load,
    sha256: annotatedSha,
    ...editFields(markText("A")),
  });
  assert.equal(run.storeWrites.length, 1);
  run.releaseWatcherLoad();
  await inFlight;
});

test("the annotation file watched stays that of the bytes shown when an older load it dropped finishes reading", async () => {
  const run = keepMineOverAWatcherLoad({ resyncFails: false });
  const { posted, panel, annotated, annotatedSha } = run;
  const { inFlight } = await run.startWatcherLoad();
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  await keepMineThenDismiss(panel, {
    data: bufferOf(annotated),
    load: first.load,
    write: 1,
  });
  assert.deepEqual([...run.watching], [annotatedSha]);
  run.releaseWatcherLoad();
  await inFlight;
  // Another window's save to the shown bytes' file is still heard.
  assert.deepEqual([...run.watching], [annotatedSha]);
});

/**
 * A file whose first writes fail, with a viewer that has a load of the disk's
 * bytes: Keep mine over it fails, and Retry then runs while it can write.
 */
function keepMineThatFailsOnce(beforeHash?: () => Promise<void>) {
  let disk = INITIAL;
  let failWrites = true;
  let holdStore = false;
  let fileReads = 0;
  const heldStore: Array<() => void> = [];
  const sha = (bytes: Uint8Array) =>
    createHash("sha256").update(bytes).digest("hex");
  const opened = open({
    read: async () => {
      fileReads += 1;
      return disk;
    },
    hash: async () => {
      await beforeHash?.();
      return sha(disk);
    },
    writeAtomic: async (_uri, bytes) => {
      if (failWrites) {
        throw new Error("EACCES: permission denied");
      }
      disk = new Uint8Array(bytes);
      return { sha256: sha(disk) };
    },
    annotations: {
      read: async () => {
        if (holdStore) {
          await new Promise<void>((resolve) => heldStore.push(resolve));
        }
        return undefined;
      },
      write: async () => undefined,
    },
  });
  const kept = bytesOf(1);
  return {
    ...opened,
    kept,
    disk: () => disk,
    /** How many times the PDF was read: each load, and Keep mine's resync, reads it. */
    fileReads: () => fileReads,
    /** The file is replaced by another program's, which a reload shows. */
    replaceOnDisk: (bytes: Uint8Array<ArrayBuffer>) => {
      disk = bytes;
    },
    holdNextStoreRead: () => {
      holdStore = true;
    },
    /** Reads that start from now on are not held. */
    stopHolding: () => {
      holdStore = false;
    },
    heldStore,
    keepMineFails: (load: number) =>
      keepMineThenDismiss(opened.panel, {
        data: bufferOf(kept),
        load,
        write: 1,
      }),
    /** Retry, with a viewer that exports what it shows if it is asked to. */
    async retryWhereTheViewerShowsTheDisk(
      { expectKept }: { expectKept: boolean } = { expectKept: true },
    ): Promise<void> {
      failWrites = false;
      holdStore = false;
      const shown = opened.posted.filter((m) => m.type === "load").at(-1);
      assert.ok(shown && shown.type === "load");
      opened.panel.postAnnotationRetry();
      const asked = opened.posted.at(-1);
      if (asked?.type === "annotationWrite") {
        await opened.receive(save(asked.load, shown.sha256, disk));
      }
      // Give a write that Retry starts time to land; one it does not start is waited out.
      for (let i = 0; i < (expectKept ? 200 : 20); i++) {
        if (expectKept && sha(disk) === sha(kept)) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    },
  };
}

test("Retry after a failed Keep mine writes the bytes the reader kept, although a reload has replaced the load they were made on", async () => {
  const run = keepMineThatFailsOnce();
  const { posted, receive, triggerWatch } = run;
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  run.replaceOnDisk(bytesOf(9));
  triggerWatch();
  await untilLoads(posted, 2);
  await run.keepMineFails(first.load);
  await run.retryWhereTheViewerShowsTheDisk();
  assert.deepEqual([...run.disk()], [...run.kept]);
  await untilLoads(posted, 3);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(
    last.sha256,
    createHash("sha256").update(run.kept).digest("hex"),
    "the viewer shows what was kept",
  );
});

test("Retry never writes the cached annotated PDF over a third revision without a new Keep mine", async () => {
  const run = keepMineThatFailsOnce();
  const { panel, posted, receive } = run;
  const conflicts: Parameters<typeof panel.keepMine>[0][] = [];
  panel.onAnnotationConflict((c) => conflicts.push(c));
  await receive({ type: "ready", mac: false });
  run.replaceOnDisk(bytesOf(9));
  await run.saveAsked(save(1, INITIAL_SHA, run.kept));
  assert.equal(conflicts.length, 1);
  await keepMineThenDismiss(panel, conflicts[0]!);
  const third = bytesOf(7);
  run.replaceOnDisk(third);
  run.triggerWatch();
  await untilLoads(posted, 2);
  await run.retryWhereTheViewerShowsTheDisk({ expectKept: false });
  assert.deepEqual(
    run.disk(),
    third,
    "consent to replace the second revision is spent",
  );
  assert.equal(conflicts.length, 2, "Retry must offer a new choice");
  await keepMineThenDismiss(panel, conflicts[1]!);
  assert.deepEqual(
    run.disk(),
    run.kept,
    "the new Keep mine still has A's annotations",
  );
});

test("Retry after a failed Keep mine does not write bytes the reader then chose Reload over", async () => {
  const run = keepMineThatFailsOnce();
  const { posted, receive, panel, triggerWatch } = run;
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  run.replaceOnDisk(bytesOf(9));
  triggerWatch();
  await untilLoads(posted, 2);
  await run.keepMineFails(first.load);
  // A second Save into This PDF met a second conflict, and the reader chose Reload.
  await panel.reloadFromDisk();
  await run.retryWhereTheViewerShowsTheDisk({ expectKept: false });
  assert.deepEqual(
    [...run.disk()],
    [...bytesOf(9)],
    "the bytes the reader chose Reload over are not written",
  );
});

test("Reload can discard a retained overwrite while Retry is checking its target", async () => {
  const checking = gate();
  const resume = gate();
  let stall = false;
  const run = keepMineThatFailsOnce(async () => {
    if (stall) {
      checking.release();
      await resume.wait;
    }
  });
  await run.receive({ type: "ready", mac: false });
  run.replaceOnDisk(bytesOf(9));
  await run.panel.reloadFromDisk();
  await run.keepMineFails(1);
  stall = true;
  const retrying = run.retryWhereTheViewerShowsTheDisk({ expectKept: false });
  await checking.wait;
  await run.panel.reloadFromDisk();
  resume.release();
  await retrying;
  assert.deepEqual(run.disk(), bytesOf(9));
});

test("a failed Keep mine does not resync over a reload already on its way, and Retry still writes what the reader kept", async () => {
  const run = keepMineThatFailsOnce();
  const { posted, receive, panel } = run;
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  run.replaceOnDisk(bytesOf(9));
  run.holdNextStoreRead();
  const inFlight = panel.reloadFromDisk();
  for (let i = 0; i < 50 && run.heldStore.length === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.equal(run.heldStore.length, 1, "the reload must be mid-flight");
  const readsBefore = run.fileReads();
  run.stopHolding();
  const keeping = run.keepMineFails(first.load);
  // A resync would wait for the held read of the same file: give it time to start.
  await Promise.race([keeping, new Promise((r) => setTimeout(r, 50))]);
  assert.equal(
    run.fileReads(),
    readsBefore,
    "nothing was written, so there is nothing to show: the reload goes on alone",
  );
  run.heldStore[0]!();
  await inFlight;
  await keeping;
  await run.retryWhereTheViewerShowsTheDisk();
  assert.deepEqual([...run.disk()], [...run.kept]);
});

test("a change read before Keep mine's rename is not shown over the PDF Keep mine wrote", async () => {
  let disk = INITIAL;
  let renaming = false;
  const annotated = bytesOf(1);
  const annotatedSha = createHash("sha256").update(annotated).digest("hex");
  const { posted, receive, panel, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      // The other program is still at the file: its change is read and
      // settled while the temporary file is written, before the rename.
      triggerWatch();
      await new Promise((resolve) => setTimeout(resolve, 300));
      renaming = true;
      disk = new Uint8Array(bytes);
      return { sha256: annotatedSha };
    },
  });
  const conflicts: Array<{ data: ArrayBuffer; load: number; write: number }> =
    [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  await saveAsked(save(first.load, INITIAL_SHA, annotated));
  assert.equal(conflicts.length, 1);
  await keepMineThenDismiss(panel, conflicts[0]!);
  assert.equal(renaming, true);
  // The rename's own notification arrives after the write.
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.notEqual(
    last.sha256,
    createHash("sha256").update(bytesOf(9)).digest("hex"),
    "the viewer must not be left on the file Keep mine overwrote",
  );
  assert.deepEqual([...disk], [...annotated]);
});

test("a change read slowly across Keep mine's rename is not shown over the PDF Keep mine wrote", async () => {
  let disk = INITIAL;
  const annotated = bytesOf(1);
  const annotatedSha = createHash("sha256").update(annotated).digest("hex");
  const theirs = bytesOf(9);
  let gate: (() => void) | undefined;
  let gateNextRead = false;
  const { posted, receive, panel, triggerWatch, saveAsked } = open({
    // The watcher's read opens the file before the rename, and finishes
    // only after the write is done: it holds the bytes the rename replaced.
    read: async () => {
      const bytes = disk;
      if (gateNextRead) {
        gateNextRead = false;
        await new Promise<void>((resolve) => (gate = resolve));
      }
      return bytes;
    },
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      gateNextRead = true;
      triggerWatch();
      await new Promise((resolve) => setTimeout(resolve, 300));
      disk = new Uint8Array(bytes);
      return { sha256: annotatedSha };
    },
  });
  const conflicts: Array<{ data: ArrayBuffer; load: number; write: number }> =
    [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = theirs;
  await saveAsked(save(first.load, INITIAL_SHA, annotated));
  await keepMineThenDismiss(panel, conflicts[0]!);
  // The write is done; only now does the slow read finish, then the
  // rename's own notification arrives.
  assert.ok(gate, "the watcher's read was under way across the rename");
  gate();
  await new Promise((resolve) => setTimeout(resolve, 100));
  triggerWatch();
  await new Promise((resolve) => setTimeout(resolve, 400));
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.notEqual(
    last.sha256,
    createHash("sha256").update(theirs).digest("hex"),
    "the viewer must not be left on the file Keep mine overwrote",
  );
  assert.deepEqual([...disk], [...annotated]);
});

test("a change another program makes while Keep mine writes is delivered once it is done", async () => {
  let disk = INITIAL;
  const later = bytesOf(7);
  const { posted, receive, panel, triggerWatch, saveAsked } = open({
    read: async () => disk,
    hash: async () => createHash("sha256").update(disk).digest("hex"),
    writeAtomic: async (_uri, bytes) => {
      disk = new Uint8Array(bytes);
      const sha256 = createHash("sha256").update(disk).digest("hex");
      await new Promise((resolve) => setTimeout(resolve, 10));
      // Another program writes right after Keep mine's rename.
      disk = later;
      triggerWatch();
      await new Promise((resolve) => setTimeout(resolve, 400));
      return { sha256 };
    },
  });
  const conflicts: Array<{ data: ArrayBuffer; load: number; write: number }> =
    [];
  panel.onAnnotationConflict((payload) => conflicts.push(payload));
  await receive({ type: "ready", mac: false });
  const first = posted.find((m) => m.type === "load");
  assert.ok(first && first.type === "load");
  disk = bytesOf(9);
  await saveAsked(save(first.load, INITIAL_SHA, bytesOf(1)));
  assert.equal(conflicts.length, 1);
  await keepMineThenDismiss(panel, conflicts[0]!);
  await untilLoads(posted, 2);
  const last = posted.filter((m) => m.type === "load").at(-1);
  assert.ok(last && last.type === "load");
  assert.equal(last.sha256, createHash("sha256").update(later).digest("hex"));
});

test("a save passes the writer the digest of the bytes it writes, computed once", async () => {
  const written: { bytes: Uint8Array; sha256: string }[] = [];
  const { posted, receive, saveAsked } = open({
    writeAtomic: async (_uri, bytes, sha256) => {
      written.push({ bytes: new Uint8Array(bytes), sha256 });
      return { sha256 };
    },
  });
  await receive({ type: "ready", mac: false });
  const load = posted.find((m) => m.type === "load");
  assert.ok(load && load.type === "load");
  const data = bytesOf(97, 98);
  await saveAsked(save(load.load, INITIAL_SHA, data));
  assert.equal(written.length, 1);
  const [first] = written;
  assert.deepEqual(first!.bytes, data);
  assert.equal(first!.sha256, createHash("sha256").update(data).digest("hex"));
});
