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
import { parseAnnotations } from "../../src/shared/annotation-store";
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
  const file: { text: string | undefined; failWrites: boolean } = {
    text: undefined,
    failWrites: false,
  };
  const annotations: PdfAnnotationFiles = {
    read: async () => {
      activity += 1;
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
  const present = new Map<number, Mark>();
  // Each pane's engine numbers its own marks: two panes give the same number.
  let nextNumber = engine * 100;
  const numberOf = (nm: string) =>
    [...present].find(([, mark]) => mark.nm === nm)![0];
  const add = (mark: Mark): AnnotationRef => {
    present.set(++nextNumber, mark);
    return refOn(nextNumber) as AnnotationRef;
  };
  const annotation = {
    export: async () => {
      activity += 1;
      return bundle(
        [...present].map(([number, mark]) => ({ ref: refOn(number), ...mark })),
      );
    },
    delete: async (ref: { objectNumber: number }) => {
      activity += 1;
      present.delete(ref.objectNumber);
    },
    // As EmbedPDF does: a name the page already has is dropped.
    import: async (incoming: AnnotationBundle) => {
      activity += 1;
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

  const held: Array<() => void> = [];
  const heldShown: Array<() => void> = [];
  const pane = { holdConfirmations: false, holdShown: false, lastSave: 0 };
  let base: string | undefined;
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
      load: LOAD,
      sha256: SHA,
      ...(base === undefined ? {} : { annotations: base }),
    }),
    keepStoreText: (text) => {
      base = text;
    },
  };
  const store = new AnnotationStore("file:///paper.pdf", files, {
    accepts: () => true,
    error: (message) => assert.fail(message),
    failed: () => undefined,
    changed: (change) => session.showStoreFile(change),
    saved: (saved) => {
      const deliver = () => session.storeSaved(saved);
      if (pane.holdConfirmations) {
        held.push(deliver);
      } else {
        deliver();
      }
    },
  });
  base = await store.read(SHA);
  const session = new StoreSession(annotation, host);
  session.restore(true);

  return {
    session,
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
    /** The number of the last save this viewer sent. */
    lastSave: () => pane.lastSave,
    /** The file's text as this viewer last had it: what its saves are merged against. */
    base: () => base,
    shown: () =>
      [...present.values()].map((mark) => `${mark.nm}=${mark.contents}`).sort(),
    create: (mark: Mark) => session.committed("create", [add(mark)], {}),
    edit: (nm: string, contents: string) => {
      present.set(numberOf(nm), { nm, contents });
      session.committed("update", [refOn(numberOf(nm)) as AnnotationRef], {});
    },
    remove: (nm: string) => {
      const ref = refOn(numberOf(nm)) as AnnotationRef;
      present.delete(numberOf(nm));
      session.committed("delete", [ref], {});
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
