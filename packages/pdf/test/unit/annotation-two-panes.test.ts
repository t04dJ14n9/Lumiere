import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AnnotationBundle,
  AnnotationCapability,
  AnnotationRef,
} from "@embedpdf/react/annotation";
import { AnnotationStore } from "../../src/host/viewer/annotation-store";
import type { PdfFiles } from "../../src/shared/host";
import { parseViewerMessage } from "../../src/shared/messages";
import {
  parseAnnotations,
  serializeAnnotations,
} from "../../src/shared/annotation-store";
import {
  StoreSession,
  type SessionHost,
} from "../../src/webview/annotation-store-session";
import { bundle, refOn } from "./support/bundle";
import { fakeAnnotationFiles, fakePdfFiles } from "./support/pdf-files";

/**
 * Two panes of one PDF, each a real `StoreSession` (the viewer) with the parts
 * of EmbedPDF it uses, and a real `AnnotationStore` (the host), over one
 * annotation file in memory. What a viewer posts goes to its store; what the
 * store reports goes back to its session, as the panel and the webview route
 * them.
 */

const SHA = "a".repeat(64);
const LOAD = 1;

interface Mark {
  nm: string;
  contents: string;
}

/** Counts what the fakes do, so `settle` can tell that nothing is left to run. */
let activity = 0;

/** Everything that needs no timer has run once a whole turn passes quietly. */
async function settle(): Promise<void> {
  for (let quiet = 0; quiet < 2;) {
    const before = activity;
    await new Promise((resolve) => setImmediate(resolve));
    quiet = activity === before ? quiet + 1 : 0;
  }
}

/** A promise that settles when `open` is called: holds back whatever awaits it. */
function gate() {
  let open = () => undefined as void;
  const closed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { closed, open };
}

function annotationFile() {
  const file: {
    text: string | undefined;
    failWrites: boolean;
    writes: number;
    /** Reads and writes wait for these, when set: a slow disk. */
    readGate?: Promise<void> | undefined;
    writeGate?: Promise<void> | undefined;
  } = { text: undefined, failWrites: false, writes: 0 };
  const annotations = fakeAnnotationFiles({
    read: async () => {
      activity += 1;
      await file.readGate;
      return file.text;
    },
    write: async (_uri, _sha256, text) => {
      activity += 1;
      file.writes += 1;
      await file.writeGate;
      if (file.failWrites) {
        throw new Error("disk full");
      }
      file.text = text;
    },
  });
  const files = fakePdfFiles({ annotations, displayPath: () => "paper.pdf" });
  return { file, files };
}

/** The `name=note` of each mark in a file's text, sorted. */
async function marksIn(text: string | undefined): Promise<string[]> {
  const stored = text === undefined ? undefined : await parseAnnotations(text);
  return (stored?.bundle.items ?? [])
    .map(({ data }) => `${data.nm}=${data.contents}`)
    .sort();
}

/** A pane that has opened the PDF and has no marks yet. */
async function openPane(
  files: PdfFiles,
  engine: number,
  openingExport: { fail?: boolean; wait?: Promise<void> } = {},
) {
  const present = new Map<number, Mark>();
  // Each pane's engine numbers its own marks: two panes give the same number.
  let nextNumber = engine * 100;
  const numberOf = (nm: string) =>
    [...present].find(([, mark]) => mark.nm === nm)![0];
  const add = (mark: Mark): AnnotationRef => {
    present.set(++nextNumber, mark);
    return refOn(nextNumber) as AnnotationRef;
  };
  // What a test makes this pane's engine do, one thing at a time.
  const engineHooks: {
    beforeExport?: () => Promise<void>;
    failExports: number;
    failDelete: boolean;
    failImport: boolean;
    importGate?: Promise<void> | undefined;
  } = {
    failExports: Number(!!openingExport.fail),
    beforeExport: async () => openingExport.wait,
    failDelete: false,
    failImport: false,
  };
  const annotation = {
    getStatus: () => "ready",
    list: () =>
      [...present].map(([number, mark]) => ({ ref: refOn(number), ...mark })),
    export: async () => {
      activity += 1;
      await engineHooks.beforeExport?.();
      if (engineHooks.failExports > 0) {
        engineHooks.failExports -= 1;
        throw new Error("export failed");
      }
      return bundle(
        [...present].map(([number, mark]) => ({ ref: refOn(number), ...mark })),
      );
    },
    delete: async (ref: { objectNumber: number }) => {
      activity += 1;
      pane.redrawn += 1;
      if (engineHooks.failDelete) {
        throw new Error("delete refused");
      }
      const gone = present.get(ref.objectNumber)!;
      // EmbedPDF records every delete for Undo; only an import can opt out.
      undoSteps.push(() => {
        present.set(ref.objectNumber, gone);
        session.resynced();
      });
      present.delete(ref.objectNumber);
      session.committed("delete", [refOn(ref.objectNumber)], {});
    },
    // As EmbedPDF does: a name the page already has is dropped.
    import: async (incoming: AnnotationBundle) => {
      activity += 1;
      pane.redrawn += 1;
      await engineHooks.importGate;
      const names = new Set([...present.values()].map((mark) => mark.nm));
      const chosen = incoming.items
        .map((item) => ({
          ...(item.data as unknown as Mark),
          ref: item.data.ref,
        }))
        .filter((mark) => !names.has(mark.nm));
      if (engineHooks.failImport) {
        throw new Error("import failed");
      }
      const annotations = chosen.map((mark) => ({
        ref: add({ nm: mark.nm, contents: mark.contents }),
      }));
      const refMap = annotations.map(({ ref }, i) => ({
        from: chosen[i]!.ref,
        to: ref,
      }));
      return { annotations, refMap, dropped: [] };
    },
  } as unknown as AnnotationCapability;

  const undoSteps: Array<() => void> = [];
  const heldConfirmations: Array<() => void> = [];

  const pane = {
    holdConfirmations: false,

    accepts: true,
    dropChanges: 0,
    lastSave: 0,
    saves: 0,
    answers: 0,
    changes: 0,
    redrawn: 0,
    errors: [] as string[],
  };
  let hostText: string | undefined;
  const host: SessionHost = {
    post: (message) => {
      activity += 1;
      const parsed = parseViewerMessage(message);
      if (parsed?.type === "annotationStoreSave") {
        pane.lastSave = parsed.save;
        pane.saves += 1;
        void store.save(parsed);
      }
      if (parsed?.type === "annotationNoteDraft") {
        store.holdDraft(parsed);
      }
    },
    loadState: () => ({
      load: LOAD,
      sha256: SHA,
      ...(hostText === undefined ? {} : { annotations: hostText }),
    }),
    keepStoreText: (text) => {
      hostText = text;
    },
    forgetUndoSteps: () => {
      undoSteps.length = 0;
    },
  };
  const store = new AnnotationStore("file:///paper.pdf", files, {
    accepts: () => pane.accepts,
    error: (message) => pane.errors.push(message),
    failed: () => undefined,
    changed: (change) => {
      if (change.save !== undefined) {
        pane.answers++;
        const deliver = () => session.showStoreFile(change);
        if (pane.holdConfirmations) {
          heldConfirmations.push(deliver);
        } else {
          deliver();
        }
        return;
      }
      pane.changes += 1;
      if (pane.dropChanges > 0) {
        pane.dropChanges -= 1;
        return;
      }
      session.showStoreFile(change);
    },
    refused: ({ save }) => {
      pane.answers++;
      session.storeFailed(save);
    },
  });
  hostText = await store.read(SHA);
  const session = new StoreSession(annotation, host);
  session.restore(true);
  // The marks the file held are shown before the pane is used.
  await settle();

  return {
    session,
    store,
    /** The tab closes: nothing more reaches the page, and its editor goes. */
    close: () => {
      pane.holdConfirmations = true;
      store.dispose();
    },
    /** `text` is in the note field of mark `nm`, not committed. */
    type: (nm: string, text: string | null) =>
      session.noteDraft(refOn(numberOf(nm)) as AnnotationRef, text),
    /** The marks the session deleted or imported in this pane's engine. */
    redrawn: () => pane.redrawn,
    engineHooks,
    holdConfirmations: () => {
      pane.holdConfirmations = true;
    },
    /** The host's confirmations that were held reach the viewer now. */
    releaseConfirmations: () => {
      pane.holdConfirmations = false;
      heldConfirmations.splice(0).forEach((deliver) => deliver());
    },
    /** The host does not accept this viewer's saves (their load is gone). */
    refuseSaves: () => {
      pane.accepts = false;
    },
    /** The next `count` files another pane saved are never shown here. */
    dropChanges: (count: number) => {
      pane.dropChanges = count;
    },
    /** The number of the last save this viewer sent. */
    lastSave: () => pane.lastSave,
    /** How many saves this viewer sent, and how many answers the host gave it. */
    saves: () => pane.saves,
    answers: () => pane.answers,
    /** Every message the host sent this viewer: files of other panes, and answers. */
    received: () => pane.changes + pane.answers,
    errors: () => pane.errors,
    /** Saves this viewer sent and keeps for the host's answer. */
    retained: () => session.awaitingEdits,
    /** Latest authoritative set delivered to the pane. */
    hostText: () => hostText,
    shown: () =>
      [...present.values()].map((mark) => `${mark.nm}=${mark.contents}`).sort(),
    /** Undo of the newest step EmbedPDF still has. */
    undo: () => undoSteps.pop()?.(),
    create: (mark: Mark) => session.committed("create", [add(mark)], {}),
    edit: (nm: string, contents: string) => {
      present.set(numberOf(nm), { nm, contents });
      session.committed("update", [refOn(numberOf(nm)) as AnnotationRef], {});
    },
    remove: (nm: string) => {
      const ref = refOn(numberOf(nm)) as AnnotationRef;
      const number = numberOf(nm);
      const mark = present.get(number)!;
      present.delete(number);
      session.committed("delete", [ref], {});
      return () => {
        present.set(number, mark);
        session.resynced();
      };
    },
  };
}

type Pane = Awaited<ReturnType<typeof openPane>>;

async function twoPanes() {
  const { file, files } = annotationFile();
  const one = await openPane(files, 1);
  const two = await openPane(files, 2);
  return { file, files, one, two };
}

/** What the file holds, and what each pane shows. */
async function stateOf(
  file: { text: string | undefined },
  ...panes: Pane[]
): Promise<{ disk: string[]; shown: string[][] }> {
  return {
    disk: await marksIn(file.text),
    shown: panes.map((pane) => pane.shown()),
  };
}

/** Every pane shows what the file holds: whatever was done, they agree. */
async function assertAgree(
  file: { text: string | undefined },
  ...panes: Pane[]
): Promise<void> {
  const { disk, shown } = await stateOf(file, ...panes);
  assert.deepEqual(
    shown,
    panes.map(() => disk),
  );
}

const M: Mark = { nm: "uuid-m", contents: "old note" };
const N: Mark = { nm: "uuid-n", contents: "N" };

test("a mark pane 1 saved and pane 2 deleted is gone from pane 1, and its next save leaves it out", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  assert.deepEqual(two.shown(), ["uuid-m=old note"]);

  two.remove("uuid-m");
  await settle();
  assert.deepEqual(one.shown(), []);

  one.create(N);
  await settle();
  assert.deepEqual(one.shown(), ["uuid-n=N"]);
  assert.deepEqual(await marksIn(file.text), ["uuid-n=N"]);
});

test("a note pane 2 changed shows in pane 1, and pane 1's next save does not write the old note back", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();

  two.edit("uuid-m", "new note");
  await settle();
  assert.deepEqual(one.shown(), ["uuid-m=new note"]);

  one.create(N);
  await settle();
  assert.deepEqual(one.shown(), ["uuid-m=new note", "uuid-n=N"]);
  assert.deepEqual(await marksIn(file.text), ["uuid-m=new note", "uuid-n=N"]);
});

// Pane 1 saves M2 and pane 2 saves a mark P, in each order. When the host kept
// pane 2's save first, pane 1 is sent the file with P, and its own save, made
// without P, is confirmed after: the confirmation may even come once that file
// is shown. However they interleave, pane 1 shows both marks, so it
// deletes both when pane 2 does.
const interleavings = [
  { name: "its save kept first", peerFirst: false, hold: false },
  { name: "the peer's save kept first", peerFirst: true, hold: false },
  {
    name: "the peer's file shown before the confirmation",
    peerFirst: true,
    hold: true,
  },
];
for (const { name, peerFirst, hold } of interleavings) {
  test(`a mark pane 1 saved without a peer's is deleted with it by that peer: ${name}`, async () => {
    const { file, one, two } = await twoPanes();
    if (hold) {
      one.holdConfirmations();
    }
    const saveOwn = () => one.create({ nm: "uuid-m2", contents: "M2" });
    const savePeers = () => two.create({ nm: "uuid-p", contents: "P" });
    const [first, second] = peerFirst
      ? [savePeers, saveOwn]
      : [saveOwn, savePeers];
    // The second comes while the first is being written: a write of its own.
    const slow = gate();
    file.writeGate = slow.closed;
    first();
    await settle();
    second();
    await settle();
    slow.open();
    await settle();
    assert.deepEqual(one.shown(), ["uuid-m2=M2", "uuid-p=P"]);
    one.releaseConfirmations();
    await settle();
    assert.deepEqual(await marksIn(file.text), ["uuid-m2=M2", "uuid-p=P"]);

    two.remove("uuid-p");
    two.remove("uuid-m2");
    await settle();
    assert.deepEqual(one.shown(), []);
    assert.equal(file.text, undefined);
  });
}

test("a failed save leaves the host set unchanged and Retry receives the saved set", async () => {
  const { file, one } = await twoPanes();
  file.failWrites = true;
  one.create(M);
  await settle();
  assert.equal(one.hostText(), undefined);

  file.failWrites = false;
  one.session.saveStore();
  await settle();
  assert.deepEqual(await marksIn(one.hostText()), ["uuid-m=old note"]);
});

test("a confirmation for another load or file does not acknowledge local edits", async () => {
  const { one } = await twoPanes();
  one.holdConfirmations();
  one.create(M);
  await settle();
  const save = one.lastSave();
  one.session.showStoreFile({
    load: LOAD + 1,
    sha256: SHA,
    revision: 1,
    save,
    text: undefined,
  });
  one.session.showStoreFile({
    sha256: "b".repeat(64),
    revision: 1,
    save,
    text: undefined,
  });
  await settle();
  assert.equal(one.hostText(), undefined);
  assert.equal(one.retained(), 1);

  one.releaseConfirmations();
  await settle();
  assert.deepEqual(await marksIn(one.hostText()), ["uuid-m=old note"]);
});

// What the reader must be able to rely on, whatever the order the two panes'
// saves, files and answers come in: the panes and the file end up agreeing,
// and a mark one pane deleted is not brought back by another.

async function threePanes() {
  const { file, files } = annotationFile();
  const one = await openPane(files, 1);
  const two = await openPane(files, 2);
  const three = await openPane(files, 3);
  return { file, files, one, two, three };
}

test("a note both panes changed at once ends the same in both and the file, and the next change holds", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  two.edit(M.nm, "B");
  one.edit(M.nm, "A");
  await settle();
  await assertAgree(file, one, two);

  // The other value than the one both show now.
  const next = one.shown()[0] === "uuid-m=A" ? "B" : "A";
  one.edit(M.nm, next);
  await settle();
  assert.deepEqual(await stateOf(file, one, two), {
    disk: [`uuid-m=${next}`],
    shown: [[`uuid-m=${next}`], [`uuid-m=${next}`]],
  });
});

test("a mark pane 1 deleted while pane 2 saved another stays deleted", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  two.create(N);
  one.remove(M.nm);
  await settle();
  assert.deepEqual(await stateOf(file, one, two), {
    disk: ["uuid-n=N"],
    shown: [["uuid-n=N"], ["uuid-n=N"]],
  });
});

// One disk write is slow while pane 1 keeps saving: however many saves wait
// for it, every one is answered when it comes, and pane 1 takes pane 2's note.
for (const later of [3, 16]) {
  test(`${later} more saves of pane 1 wait behind a slow write of the note both panes changed`, async () => {
    const { file, one, two } = await twoPanes();
    one.create(M);
    await settle();
    const slow = gate();
    file.writeGate = slow.closed;
    one.edit(M.nm, "A");
    await settle();
    two.edit(M.nm, "B");
    await settle();
    const marks = Array.from({ length: later }, (_, index) => ({
      nm: `uuid-x${index}`,
      contents: "x",
    }));
    for (const mark of marks) {
      one.create(mark);
      await settle();
    }
    slow.open();
    await settle();
    const all = [
      "uuid-m=B",
      ...marks.map((mark) => `${mark.nm}=${mark.contents}`),
    ].sort();
    assert.deepEqual(await stateOf(file, one, two), {
      disk: all,
      shown: [all, all],
    });
    assert.equal(one.retained(), 0);
  });
}

// A file that fails to show in one pane, or never reaches it, is shown with
// the next one: what that pane deletes afterwards is gone from the file.
const missedShows = [
  {
    name: "its engine fails to export",
    miss: (pane: Pane) => {
      pane.engineHooks.failExports = 1;
    },
  },
  {
    name: "the notice never reaches the pane",
    miss: (pane: Pane) => pane.dropChanges(1),
  },
];
for (const { name, miss } of missedShows) {
  test(`a file pane 1 did not show is shown with the next, and pane 1 can delete its mark: ${name}`, async () => {
    const { file, one, two } = await twoPanes();
    miss(one);
    two.create(M);
    await settle();
    two.create(N);
    await settle();
    assert.deepEqual(one.shown(), ["uuid-m=old note", "uuid-n=N"]);

    one.remove(M.nm);
    await settle();
    assert.deepEqual(await stateOf(file, one, two), {
      disk: ["uuid-n=N"],
      shown: [["uuid-n=N"], ["uuid-n=N"]],
    });
  });
}

test("17 files shown in pane 1 are each remembered, so it can delete the first one's mark", async () => {
  const { file, one, two } = await twoPanes();
  // No show acknowledgements are required by the operation protocol.
  const marks = Array.from({ length: 17 }, (_, index) => ({
    nm: `uuid-x${index}`,
    contents: "x",
  }));
  for (const mark of marks) {
    two.create(mark);
    await settle();
  }
  assert.equal(one.received(), 17);
  await settle();
  one.remove("uuid-x0");
  await settle();
  const rest = marks
    .slice(1)
    .map((mark) => `${mark.nm}=x`)
    .sort();
  assert.deepEqual(await stateOf(file, one, two), {
    disk: rest,
    shown: [rest, rest],
  });
});

test("a mark pane 1 deleted while it was showing pane 2's file is not brought back by that file", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  const showing = gate();
  one.engineHooks.importGate = showing.closed;
  two.create(N);
  await settle();
  one.remove(M.nm);
  await settle();
  one.engineHooks.importGate = undefined;
  showing.open();
  await settle();
  assert.deepEqual(await stateOf(file, one, two), {
    disk: ["uuid-n=N"],
    shown: [["uuid-n=N"], ["uuid-n=N"]],
  });
});

// An import can fail after the engine has already deleted the old version.
for (const origin of ["came with the file", "pane 1 made itself"]) {
  test(`a note pane 2 changed, which pane 1 could not show, is not deleted from the file by pane 1's next save: it ${origin}`, async () => {
    const { file, files } = annotationFile();
    if (origin === "came with the file") {
      file.text = serializeAnnotations(bundle([{ ref: refOn(1), ...M }]))!;
    }
    const one = await openPane(files, 1);
    const two = await openPane(files, 2);
    if (origin === "pane 1 made itself") {
      one.create(M);
      await settle();
    }
    one.engineHooks.failImport = true;
    two.edit(M.nm, "B");
    await settle();
    one.engineHooks.failImport = false;
    one.create(N);
    await settle();
    assert.deepEqual(await marksIn(file.text), ["uuid-m=B", "uuid-n=N"]);
  });
}

test("a mark pane 2 deleted, which pane 1's engine refused to delete, is not written back by pane 1's next save", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  one.engineHooks.failDelete = true;
  two.remove(M.nm);
  await settle();
  one.engineHooks.failDelete = false;
  one.create(N);
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-n=N"]);
});

test("a mark deleted in one pane and changed in another, then deleted in a third, ends deleted everywhere", async () => {
  const { file, one, two, three } = await threePanes();
  one.create(M);
  await settle();
  one.remove(M.nm);
  two.edit(M.nm, "C");
  three.remove(M.nm);
  await settle();
  await assertAgree(file, one, two, three);
});

test("a mark pane 1 could not save and then deleted, while it shows pane 2's file, is not saved after all", async () => {
  const { file, one, two } = await twoPanes();
  file.failWrites = true;
  one.create(M);
  await settle();
  file.failWrites = false;
  const showing = gate();
  one.engineHooks.importGate = showing.closed;
  two.create(N);
  await settle();
  one.remove(M.nm);
  await settle();
  one.engineHooks.importGate = undefined;
  showing.open();
  await settle();
  assert.deepEqual(await stateOf(file, one, two), {
    disk: ["uuid-n=N"],
    shown: [["uuid-n=N"], ["uuid-n=N"]],
  });
});

test("a file with a mark added and a mark deleted shows the added one where the engine refuses the deletion", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  one.engineHooks.failDelete = true;
  two.remove(M.nm);
  two.create(N);
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-n=N"]);
  assert.ok(one.shown().includes("uuid-n=N"));
});

test("two panes leave an unreadable annotation file untouched", async () => {
  const { file, files } = annotationFile();
  const original = "not json";
  file.text = original;
  const one = await openPane(files, 1);
  const two = await openPane(files, 2);
  one.create(M);
  two.create(N);
  await settle();
  assert.equal(file.text, original);
  assert.equal(one.saves() + two.saves(), 0);
});

test("a pane whose saves keep failing holds none of them for an answer, and each was answered", async () => {
  const { file, files } = annotationFile();
  file.failWrites = true;
  const one = await openPane(files, 1);
  one.create(M);
  await settle();
  for (let edit = 0; edit < 64; edit++) {
    one.edit(M.nm, `note ${edit}`);
    await settle();
  }
  assert.equal(one.retained(), 0);
  assert.equal(one.answers(), one.saves());
  assert.equal(one.saves(), 65);
});

test("a save the host refused is answered and held for nothing", async () => {
  const refused = await openPane(annotationFile().files, 1);
  refused.refuseSaves();
  for (let edit = 0; edit < 20; edit++) {
    refused.create({ nm: `uuid-x${edit}`, contents: "x" });
    await settle();
  }
  assert.equal(refused.retained(), 0);
  assert.equal(refused.answers(), 20);
});

test("a save the host kept is answered once, in the pane that sent it and not in the other", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  two.create(N);
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note", "uuid-n=N"]);
  assert.deepEqual([one.saves(), one.answers()], [1, 1]);
  assert.deepEqual([two.saves(), two.answers()], [1, 1]);
  assert.deepEqual([one.retained(), two.retained()], [0, 0]);
});

test("a save the host closed before it ran, with the pane it came from, still reaches the other pane", async () => {
  const { file, one, two } = await twoPanes();
  const slow = gate();
  file.readGate = slow.closed;
  one.create(M);
  await settle();
  one.store.dispose();
  slow.open();
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note"]);
  assert.deepEqual(two.shown(), ["uuid-m=old note"]);
});

test("another window commits after the first read; the writer retries its operations on the newer file", async () => {
  const { file, files } = annotationFile();
  const peer = serializeAnnotations(bundle([{ ref: refOn(1), ...N }]))!;
  let attempts = 0;
  files.annotations.replace = async (_uri, _hash, { disk, written }) => {
    if (++attempts === 1) {
      file.text = peer;
    }
    if (disk !== file.text) {
      return false;
    }
    file.text = written;
    return true;
  };
  const one = await openPane(files, 1);
  one.create(M);
  await settle();
  assert.equal(attempts, 2);
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note", "uuid-n=N"]);
  await assertAgree(file, one);
  assert.equal(one.received(), 1);
});

for (const heldExport of [1, 2]) {
  test(`undo during deletion confirmation export ${heldExport} restores the mark on disk`, async () => {
    const { one, file } = await twoPanes();
    one.create(M);
    await settle();
    // A peer mark on disk makes this confirmation reconcile with the engine.
    file.text = serializeAnnotations(
      bundle([
        { ref: refOn(1), ...M },
        { ref: refOn(2), ...N },
      ]),
    );
    one.holdConfirmations();
    const undo = one.remove(M.nm);
    await settle();
    assert.deepEqual(await marksIn(file.text), ["uuid-n=N"]);
    const entered = gate();
    const resume = gate();
    let exports = 0;
    one.engineHooks.beforeExport = async () => {
      if (++exports === heldExport) {
        entered.open();
        await resume.closed;
      }
    };
    one.releaseConfirmations();
    await entered.closed;
    undo();
    resume.open();
    await settle();
    assert.deepEqual(await marksIn(file.text), ["uuid-m=old note", "uuid-n=N"]);
  });
}

test("an export failure on open leaves later edits and Retry able to save", async () => {
  const { files, file } = annotationFile();
  file.text = serializeAnnotations(bundle([{ ref: refOn(7), ...M }]));
  const pane = await openPane(files, 1, { fail: true });
  assert.equal(pane.shown().length, 1);
  pane.engineHooks.failExports = 1;
  pane.create(N);
  await settle();
  assert.equal(pane.saves(), 0);
  pane.session.saveStore();
  await settle();
  assert.deepEqual(await marksIn(file.text), [
    `${M.nm}=${M.contents}`,
    `${N.nm}=${N.contents}`,
  ]);
  pane.remove(M.nm);
  await settle();
  assert.deepEqual(await marksIn(file.text), [`${N.nm}=${N.contents}`]);
});

test("deleting an imported mark immediately after a failed opening export persists", async () => {
  const { files, file } = annotationFile();
  file.text = serializeAnnotations(bundle([{ ref: refOn(7), ...M }]));
  const pane = await openPane(files, 1, { fail: true });
  pane.remove(M.nm);
  await settle();
  assert.deepEqual(await marksIn(file.text), []);
});

test("undo before the deletion export finishes keeps the restored mark on disk", async () => {
  const { one, file } = await twoPanes();
  one.create(M);
  await settle();
  const entered = gate();
  const resume = gate();
  one.engineHooks.beforeExport = () => {
    entered.open();
    return resume.closed;
  };
  const undo = one.remove(M.nm);
  await entered.closed;
  undo();
  resume.open();
  await settle();
  assert.deepEqual(await marksIn(file.text), [`${M.nm}=${M.contents}`]);
});

test("a queued highlight saves both edits after the first write fails", async () => {
  const { file, files } = annotationFile();
  const pane = await openPane(files, 1);
  const first = gate();
  const replace = files.annotations.replace;
  let attempts = 0;
  files.annotations.replace = async (...args) => {
    if (++attempts === 1) {
      await first.closed;
      throw new Error("disk full");
    }
    return replace(...args);
  };
  pane.create(M);
  await settle();
  assert.equal(attempts, 1);
  pane.create(N);
  await settle();
  first.open();
  await settle();
  assert.equal(attempts, 2);
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note", "uuid-n=N"]);
});

test("deleting a restored mark before the opening export captures it persists", async () => {
  const { file, files } = annotationFile();
  file.text = serializeAnnotations(bundle([{ ref: refOn(7), ...M }]));
  const opening = gate();
  const pane = await openPane(files, 1, { wait: opening.closed });
  pane.remove(M.nm);
  opening.open();
  await settle();
  assert.equal(file.text, undefined);
  assert.deepEqual(pane.shown(), []);
});

test("editing a note beside an image stamp exports the pane once", async () => {
  const { file, files } = annotationFile();
  const pane = await openPane(files, 1);
  const stamp = {
    nm: "stamp",
    contents: "",
    subtype: "stamp",
    drawing: new Uint8Array(2048),
  };
  pane.create(stamp);
  pane.create(M);
  await settle();
  let exports = 0;
  pane.engineHooks.beforeExport = async () => {
    exports++;
  };
  pane.edit(M.nm, "updated");
  await settle();
  assert.deepEqual(await marksIn(file.text), ["stamp=", "uuid-m=updated"]);
  assert.equal(exports, 1);
});

for (const change of ["edited", "deleted"] as const) {
  test(`undo cannot take back a mark the other pane ${change}`, async () => {
    const { file, one, two } = await twoPanes();
    one.create(M);
    await settle();
    if (change === "edited") {
      two.edit(M.nm, "written in pane two");
    } else {
      two.remove(M.nm);
    }
    await settle();
    const theirs = change === "edited" ? ["uuid-m=written in pane two"] : [];
    one.undo();
    await settle();
    assert.deepEqual(one.shown(), theirs);
    await assertAgree(file, one, two);
  });
}

// A slow disk: the page sends every save as soon as it is ready, and the host
// takes those that wait for a write into the next one.

test("saves go out without waiting for an answer, and those behind one write are written together", async () => {
  const { file, one, two } = await twoPanes();
  const slow = gate();
  file.writeGate = slow.closed;
  one.create(M);
  await settle();
  one.edit(M.nm, "A");
  await settle();
  one.create(N);
  await settle();
  two.create({ nm: "uuid-p", contents: "P" });
  await settle();
  assert.deepEqual([one.saves(), two.saves()], [3, 1]);
  slow.open();
  await settle();
  const all = ["uuid-m=A", "uuid-n=N", "uuid-p=P"];
  assert.deepEqual(await stateOf(file, one, two), {
    disk: all,
    shown: [all, all],
  });
  assert.equal(file.writes, 2);
  assert.deepEqual([one.answers(), two.answers()], [3, 1]);
  assert.deepEqual([one.retained(), two.retained()], [0, 0]);
});

test("a pane's own answers, one for each save, cost no engine work", async () => {
  const { file, one } = await twoPanes();
  const first = gate();
  file.writeGate = first.closed;
  one.create(M);
  await settle();
  one.create(N);
  await settle();
  one.edit(M.nm, "A");
  await settle();
  // The next write is held too: the save made now waits behind it.
  const second = gate();
  file.writeGate = second.closed;
  first.open();
  await settle();
  one.create({ nm: "uuid-o", contents: "O" });
  await settle();
  let exports = 0;
  one.engineHooks.beforeExport = async () => {
    exports++;
  };
  second.open();
  await settle();
  assert.equal(one.answers(), 4);
  assert.equal(exports, 0);
  assert.equal(one.redrawn(), 0);
});

test("an own answer takes away a peer's mark shown since the save and deleted by its write", async () => {
  const { file, one, two } = await twoPanes();
  const slow = gate();
  file.writeGate = slow.closed;
  two.create(N);
  await settle();
  // Both wait for the peer's write, and go into the next one.
  one.create(M);
  await settle();
  two.remove(N.nm);
  await settle();
  slow.open();
  await settle();
  // The answer's file holds what pane 1 sent, but its engine has N by now.
  assert.deepEqual(await stateOf(file, one, two), {
    disk: ["uuid-m=old note"],
    shown: [["uuid-m=old note"], ["uuid-m=old note"]],
  });
});

test("what a pane sent is written though its tab closes before the first answer", async () => {
  const { file, one, two } = await twoPanes();
  const slow = gate();
  file.writeGate = slow.closed;
  one.create({ nm: "uuid-m", contents: "" });
  await settle();
  one.edit(M.nm, "the note");
  await settle();
  one.create(N);
  await settle();
  one.close();
  slow.open();
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=the note", "uuid-n=N"]);
  assert.deepEqual(two.shown(), ["uuid-m=the note", "uuid-n=N"]);
});

test("saves waiting for one write are applied in the order they came", async () => {
  const { file, one, two } = await twoPanes();
  one.create(N);
  await settle();
  const slow = gate();
  file.writeGate = slow.closed;
  one.edit(N.nm, "busy");
  await settle();
  one.create(M);
  await settle();
  one.edit(M.nm, "B");
  await settle();
  const undo = one.remove(M.nm);
  await settle();
  undo();
  await settle();
  one.remove(N.nm);
  await settle();
  slow.open();
  await settle();
  assert.deepEqual(await stateOf(file, one, two), {
    disk: ["uuid-m=B"],
    shown: [["uuid-m=B"], ["uuid-m=B"]],
  });
  assert.equal(file.writes, 3);
});

test("a write that fails with nothing behind it refuses every save it held, and they go again", async () => {
  const { file, one } = await twoPanes();
  const slow = gate();
  file.writeGate = slow.closed;
  one.create(M);
  await settle();
  one.create(N);
  await settle();
  file.failWrites = true;
  slow.open();
  await settle();
  assert.equal(file.text, undefined);
  assert.equal(one.answers(), 2);
  assert.equal(one.retained(), 0);

  file.failWrites = false;
  one.session.saveStore();
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note", "uuid-n=N"]);
});

// The note field commits when it loses the focus. A tab closed with the focus
// in it commits nothing, so the page hands the text over while it is typed.

test("a note still being typed is written when its tab closes", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  one.type(M.nm, "half a sen");
  one.type(M.nm, "half a sentence");
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note"]);
  one.close();
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=half a sentence"]);
  assert.deepEqual(two.shown(), ["uuid-m=half a sentence"]);
});

test("a note typed behind a slow write is written after it, on the mark that write makes", async () => {
  const { file, one } = await twoPanes();
  const slow = gate();
  file.writeGate = slow.closed;
  one.create(M);
  await settle();
  one.type(M.nm, "typed");
  one.close();
  await settle();
  slow.open();
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=typed"]);
});

test("a typed note is dropped once it is cancelled, or committed by a save", async () => {
  const { file, files, one, two } = await twoPanes();
  one.create(M);
  await settle();
  one.type(M.nm, "cancelled");
  one.type(M.nm, null);
  one.close();
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note"]);

  two.type(M.nm, "committed");
  two.edit(M.nm, "committed");
  await settle();
  const three = await openPane(files, 3);
  three.edit(M.nm, "written later");
  await settle();
  two.close();
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=written later"]);
});

test("a note typed for a mark another pane deletes meanwhile does not bring it back", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();
  one.type(M.nm, "too late");
  two.remove(M.nm);
  await settle();
  one.close();
  await settle();
  assert.equal(file.text, undefined);
});
