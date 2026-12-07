import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AnnotationBundle,
  AnnotationCapability,
  AnnotationRef,
} from "@embedpdf/react/annotation";
import { AnnotationStore } from "../../src/host/viewer/annotation-store";
import type { PdfAnnotationFiles, PdfFiles } from "../../src/shared/host";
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

function annotationFile() {
  const file: {
    text: string | undefined;
    failWrites: boolean;
    failReads: boolean;
  } = { text: undefined, failWrites: false, failReads: false };
  const annotations: PdfAnnotationFiles = {
    read: async () => {
      activity += 1;
      if (file.failReads) {
        throw new Error("EBUSY");
      }
      return file.text;
    },
    write: async (_uri, _sha256, text) => {
      activity += 1;
      if (file.failWrites) {
        throw new Error("disk full");
      }
      file.text = text;
    },
  };
  const files = {
    annotations,
    displayPath: () => "paper.pdf",
  } as unknown as PdfFiles;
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
async function openPane(files: PdfFiles, engine: number) {
  // What the fake engine gets wrong when told to.
  const faults = {
    exports: 0,
    imports: false,
    deletes: false,
    importGate: undefined as Promise<void> | undefined,
  };
  // As in the webview, one for the whole page: the load it shows and the base
  // it has for the file, which any session of the page writes.
  const page: { load: number; annotations: string | undefined } = {
    load: LOAD,
    annotations: undefined,
  };
  // Each pane's engine numbers its own marks: two panes give the same number.
  let nextNumber = engine * 100;
  const held: Array<() => void> = [];
  const heldShown: Array<() => void> = [];
  const pane = {
    holdConfirmations: false,
    holdShown: false,
    lastSave: 0,
    tolerateErrors: false,
  };
  const errors: string[] = [];
  const host: SessionHost = {
    post: (message) => {
      activity += 1;
      const parsed = parseViewerMessage(message);
      if (parsed?.type === "annotationStoreSave") {
        pane.lastSave = parsed.save;
        void store.save(parsed);
      } else if (parsed?.type === "annotationStoreShown") {
        const answer = () => void store.shown(parsed);
        if (pane.holdShown) {
          heldShown.push(answer);
        } else {
          answer();
        }
      }
    },
    loadState: () => ({
      load: page.load,
      sha256: SHA,
      ...(page.annotations === undefined
        ? {}
        : { annotations: page.annotations }),
    }),
    keepStoreText: (text) => {
      page.annotations = text;
    },
  };
  /** One opened document: its marks, and the session that saves them. */
  const openDocument = () => {
    const present = new Map<number, Mark>();
    const add = (mark: Mark): AnnotationRef => {
      present.set(++nextNumber, mark);
      return refOn(nextNumber) as AnnotationRef;
    };
    const annotation = {
      export: async () => {
        activity += 1;
        if (faults.exports > 0) {
          faults.exports -= 1;
          throw new Error("export failed");
        }
        return bundle(
          [...present].map(([number, mark]) => ({
            ref: refOn(number),
            ...mark,
          })),
        );
      },
      delete: async (ref: { objectNumber: number }) => {
        activity += 1;
        if (faults.deletes) {
          throw new Error("delete rejected");
        }
        present.delete(ref.objectNumber);
      },
      // As EmbedPDF does: a name the page already has is dropped.
      import: async (incoming: AnnotationBundle) => {
        activity += 1;
        await faults.importGate;
        if (faults.imports) {
          throw new Error("import failed");
        }
        const names = new Set([...present.values()].map((mark) => mark.nm));
        const annotations = incoming.items
          .map((item) => item.data as unknown as Mark)
          .filter((mark) => !names.has(mark.nm))
          .map((mark) => ({
            ref: add({ nm: mark.nm, contents: mark.contents }),
          }));
        return { annotations, refMap: [], dropped: [] };
      },
    } as unknown as AnnotationCapability;
    return { present, add, session: new StoreSession(annotation, host) };
  };
  let current = openDocument();
  const store = new AnnotationStore("file:///paper.pdf", files, {
    accepts: () => true,
    error: (message) => {
      if (!pane.tolerateErrors) {
        assert.fail(message);
      }
      errors.push(message);
    },
    failed: () => undefined,
    changed: (change) => {
      current.session.showStoreFile(change);
      return true;
    },
    saved: (saved) => {
      const deliver = () => current.session.storeSaved(saved);
      if (pane.holdConfirmations) {
        held.push(deliver);
      } else {
        deliver();
      }
    },
  });
  page.annotations = await store.read(SHA);
  current.session.restore(true);
  const numberOf = (nm: string) =>
    [...current.present].find(([, mark]) => mark.nm === nm)![0];

  return {
    get session() {
      return current.session;
    },
    faults,
    errors,
    tolerateErrors: () => {
      pane.tolerateErrors = true;
    },
    holdConfirmations: () => {
      pane.holdConfirmations = true;
    },
    /**
     * The host's confirmations that were held reach the viewer now: all, or
     * only those at these places (the others never arrive).
     */
    releaseConfirmations: (only?: number[]) => {
      pane.holdConfirmations = false;
      const all = held.splice(0);
      (only ? only.map((index) => all[index]!) : all).forEach((d) => d());
    },
    /** The viewer's answers that a peer's file was shown stay with it until released. */
    holdShown: () => {
      pane.holdShown = true;
    },
    releaseShown: () => {
      pane.holdShown = false;
      heldShown.splice(0).forEach((answer) => answer());
    },
    /** The PDF is opened again in this pane: a new load, with the file as the host reads it. */
    reload: async () => {
      page.load += 1;
      page.annotations = await store.read(SHA);
      current = openDocument();
    },
    /** The opened document brings back the file's annotations. */
    restore: () => current.session.restore(true),
    /** The number of the last save this viewer sent. */
    lastSave: () => pane.lastSave,
    /** The file's text as this viewer last had it: what its saves are merged against. */
    base: () => page.annotations,
    shown: () =>
      [...current.present.values()]
        .map((mark) => `${mark.nm}=${mark.contents}`)
        .sort(),
    create: (mark: Mark) =>
      current.session.committed("create", [current.add(mark)], {}),
    edit: (nm: string, contents: string) => {
      current.present.set(numberOf(nm), { nm, contents });
      current.session.committed(
        "update",
        [refOn(numberOf(nm)) as AnnotationRef],
        {},
      );
    },
    remove: (nm: string) => {
      const ref = refOn(numberOf(nm)) as AnnotationRef;
      current.present.delete(numberOf(nm));
      current.session.committed("delete", [ref], {});
    },
  };
}

async function twoPanes() {
  const { file, files } = annotationFile();
  const one = await openPane(files, 1);
  const two = await openPane(files, 2);
  return { file, one, two };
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
// is shown. However they interleave, pane 1's base has both marks, so it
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
    if (peerFirst) {
      savePeers();
      saveOwn();
    } else {
      saveOwn();
      savePeers();
    }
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

test("a save the host failed leaves the base as it was, and the retry's save becomes it", async () => {
  const { file, one } = await twoPanes();
  file.failWrites = true;
  one.create(M);
  await settle();
  assert.equal(one.base(), undefined);

  file.failWrites = false;
  one.session.saveStore();
  await settle();
  assert.deepEqual(await marksIn(one.base()), ["uuid-m=old note"]);
});

test("a confirmation for another load or file does not move the base", async () => {
  const { one } = await twoPanes();
  one.holdConfirmations();
  one.create(M);
  await settle();
  const save = one.lastSave();
  one.session.storeSaved({ load: LOAD + 1, sha256: SHA, save });
  one.session.storeSaved({ load: LOAD, sha256: "b".repeat(64), save });
  await settle();
  assert.equal(one.base(), undefined);

  one.releaseConfirmations();
  await settle();
  assert.deepEqual(await marksIn(one.base()), ["uuid-m=old note"]);
});

test("the same note changed in both panes at once ends as the last save's in both, and the next change is kept", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();

  // Pane 2's save is kept first and pane 1's, the last, wins.
  two.edit("uuid-m", "B");
  one.edit("uuid-m", "A");
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=A"]);
  assert.deepEqual(one.shown(), ["uuid-m=A"]);
  assert.deepEqual(two.shown(), ["uuid-m=A"]);

  // Pane 1 now writes the note pane 2 had: a change, not a repeat of the base.
  one.edit("uuid-m", "B");
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=B"]);
  assert.deepEqual(two.shown(), ["uuid-m=B"]);
});

test("a mark deleted in one pane stays deleted when another pane's save, made while it was still there, is shown", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();

  two.create(N);
  one.remove("uuid-m");
  await settle();
  assert.deepEqual(one.shown(), ["uuid-n=N"]);
  assert.deepEqual(two.shown(), ["uuid-n=N"]);
  assert.deepEqual(await marksIn(file.text), ["uuid-n=N"]);

  one.create({ nm: "uuid-q", contents: "Q" });
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-n=N", "uuid-q=Q"]);
});

test("a confirmation is kept however many saves follow it before it arrives", async () => {
  const { one, two } = await twoPanes();
  one.holdConfirmations();
  one.create(M);
  await settle();
  // Later saves that are never confirmed (their writes failed).
  const later = Array.from({ length: 17 }, (_, index) => ({
    nm: `uuid-n${index}`,
    contents: `${index}`,
  }));
  for (const mark of later) {
    one.create(mark);
    await settle();
  }
  one.releaseConfirmations([0]);
  await settle();

  two.remove("uuid-m");
  await settle();
  assert.deepEqual(
    one.shown(),
    later.map((mark) => `${mark.nm}=${mark.contents}`).sort(),
  );
});

test("two note changes of a peer shown before the viewer answers the first leave the host with the same base", async () => {
  const { file, one, two } = await twoPanes();
  one.create(M);
  await settle();

  one.holdShown();
  two.edit("uuid-m", "B");
  await settle();
  two.edit("uuid-m", "C");
  await settle();
  assert.deepEqual(one.shown(), ["uuid-m=C"]);
  one.releaseShown();
  await settle();

  // Back to the first of the peer's notes: a change from C.
  one.edit("uuid-m", "B");
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-m=B"]);
  assert.deepEqual(two.shown(), ["uuid-m=B"]);
});

test("a file the viewer failed to show is not counted as shown in the next one's base", async () => {
  const { file, one, two } = await twoPanes();
  one.tolerateErrors();
  // Pane 1 cannot read its own marks to show the first file, and shows the second.
  one.faults.exports = 1;
  two.create(M);
  await settle();
  two.create(N);
  await settle();
  assert.deepEqual(one.shown(), ["uuid-m=old note", "uuid-n=N"]);
  one.remove("uuid-m");
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-n=N"]);
  assert.deepEqual(two.shown(), ["uuid-n=N"]);
});

test("a viewer that shows files only after more than the host remembers, still has the base of them all", async () => {
  const { file, one, two } = await twoPanes();
  one.holdShown();
  two.create(M);
  await settle();
  for (let i = 0; i < 16; i++) {
    two.create({ nm: `uuid-x${i}`, contents: `${i}` });
    await settle();
  }
  one.releaseShown();
  await settle();
  assert.equal(one.shown().length, 17);
  one.remove("uuid-m");
  await settle();
  assert.equal((await marksIn(file.text)).includes("uuid-m=old note"), false);
  assert.equal(two.shown().includes("uuid-m=old note"), false);
});

/** Both panes show M, which the file holds. */
async function twoPanesWithM() {
  const { file, files } = annotationFile();
  file.text = serializeAnnotations(bundle([{ ref: refOn(1), ...M }])) as string;
  const one = await openPane(files, 1);
  const two = await openPane(files, 2);
  await settle();
  return { file, one, two };
}

test("a deletion the engine refuses does not put the mark back into the file", async () => {
  const { file, one, two } = await twoPanesWithM();
  one.faults.deletes = true;
  two.remove("uuid-m");
  await settle();
  // The mark stays here, but the file is not shown: the base still has it.
  assert.deepEqual(one.shown(), ["uuid-m=old note"]);
  one.faults.deletes = false;
  one.create(N);
  await settle();
  assert.deepEqual(await marksIn(file.text), ["uuid-n=N"]);
});

test("a file imported while the PDF was opened again is not the new load's base", async () => {
  const { file, one, two } = await twoPanes();
  let release!: () => void;
  one.faults.importGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  two.create(M);
  await settle();
  two.create(N);
  await settle();
  // The file holds M and N when the PDF is opened again; the import of M ends after.
  await one.reload();
  release();
  await settle();
  one.restore();
  await settle();
  assert.deepEqual(one.shown(), ["uuid-m=old note", "uuid-n=N"]);
  one.create({ nm: "uuid-q", contents: "Q" });
  await settle();
  assert.deepEqual(await marksIn(file.text), [
    "uuid-m=old note",
    "uuid-n=N",
    "uuid-q=Q",
  ]);
});

test("a file that cannot be read when the PDF is opened again leaves the marks in it alone", async () => {
  const { file, one } = await twoPanes();
  one.create(M);
  await settle();
  one.tolerateErrors();
  file.failReads = true;
  await one.reload();
  file.failReads = false;
  one.restore();
  one.create(N);
  await settle();
  // Pane 1 was given no marks, so it deleted none.
  assert.deepEqual(await marksIn(file.text), ["uuid-m=old note", "uuid-n=N"]);
});

test("the base of the bytes shown before is dropped once the saves already accepted for them are done", async () => {
  const kept = new Map<string, string>();
  const files = {
    annotations: {
      read: async (_uri: string, sha256: string) => kept.get(sha256),
      write: async (_uri: string, sha256: string, text: string | undefined) => {
        if (text === undefined) {
          kept.delete(sha256);
        } else {
          kept.set(sha256, text);
        }
      },
    } satisfies PdfAnnotationFiles,
    displayPath: () => "paper.pdf",
  } as unknown as PdfFiles;
  const store = new AnnotationStore("file:///paper.pdf", files, {
    accepts: () => true,
    error: (message) => assert.fail(message),
    failed: () => undefined,
    changed: () => undefined,
    saved: () => undefined,
  });
  const marks = (...list: Mark[]) =>
    serializeAnnotations(
      bundle(list.map((mark, index) => ({ ref: refOn(40 + index), ...mark }))),
    ) as string;
  const save = (text: string | null) =>
    store.save({
      type: "annotationStoreSave",
      load: 1,
      sha256: SHA,
      save: 1,
      text,
    });
  kept.set(SHA, marks(M, N));
  await store.read(SHA);

  // The viewer is sent other bytes while its save of the old ones is on its
  // way: the save still deletes M, which its base has.
  const saving = save(marks(N));
  store.forgetOthers("b".repeat(64));
  await saving;
  assert.deepEqual(await marksIn(kept.get(SHA)), ["uuid-n=N"]);

  // Afterwards it has no base for them: a save for them deletes nothing.
  kept.set(SHA, marks(M, N));
  await store.read(SHA);
  store.forgetOthers("b".repeat(64));
  await settle();
  await save(marks(N));
  assert.deepEqual(await marksIn(kept.get(SHA)), [
    "uuid-m=old note",
    "uuid-n=N",
  ]);
});
