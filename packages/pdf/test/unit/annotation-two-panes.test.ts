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

/** A promise that settles when `open` is called: holds back whatever awaits it. */
function gate() {
  let open = () => undefined as void;
  const closed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { closed, open };
}

function annotationFile(withFiles = true) {
  const file: {
    text: string | undefined;
    failWrites: boolean;
    /** Reads and writes wait for these, when set: a slow disk. */
    readGate?: Promise<void> | undefined;
    writeGate?: Promise<void> | undefined;
  } = { text: undefined, failWrites: false };
  const annotations: PdfAnnotationFiles = {
    read: async () => {
      activity += 1;
      await file.readGate;
      return file.text;
    },
    write: async (_uri, _sha256, text) => {
      activity += 1;
      await file.writeGate;
      if (file.failWrites) {
        throw new Error("disk full");
      }
      file.text = text;
    },
  };
  const files = {
    ...(withFiles ? { annotations } : {}),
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
  // What a test makes this pane's engine do, one thing at a time.
  const engineHooks: {
    failExports: number;
    failDelete: boolean;
    failImport: boolean;
    importGate?: Promise<void> | undefined;
  } = { failExports: 0, failDelete: false, failImport: false };
  const annotation = {
    export: async () => {
      activity += 1;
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
      if (engineHooks.failDelete) {
        throw new Error("delete refused");
      }
      present.delete(ref.objectNumber);
    },
    // As EmbedPDF does: a name the page already has is dropped.
    import: async (incoming: AnnotationBundle) => {
      activity += 1;
      await engineHooks.importGate;
      const names = new Set([...present.values()].map((mark) => mark.nm));
      const chosen = incoming.items
        .map((item) => item.data as unknown as Mark)
        .filter((mark) => !names.has(mark.nm));
      if (engineHooks.failImport) {
        throw new Error("import failed");
      }
      const annotations = chosen.map((mark) => ({
        ref: add({ nm: mark.nm, contents: mark.contents }),
      }));
      return { annotations, refMap: [], dropped: [] };
    },
  } as unknown as AnnotationCapability;

  const heldConfirmations: Array<() => void> = [];
  const heldShown: Array<() => void> = [];
  const pane = {
    holdConfirmations: false,
    holdShown: false,
    accepts: true,
    dropChanges: 0,
    lastSave: 0,
    saves: 0,
    answers: 0,
    changes: 0,
    errors: [] as string[],
  };
  let base: string | undefined;
  const host: SessionHost = {
    post: (message) => {
      activity += 1;
      const parsed = parseViewerMessage(message);
      if (parsed?.type === "annotationStoreSave") {
        pane.lastSave = parsed.save;
        pane.saves += 1;
        void store.save(parsed);
      } else if (parsed?.type === "annotationStoreShown") {
        const deliver = () => void store.shown(parsed);
        if (pane.holdShown) {
          heldShown.push(deliver);
        } else {
          deliver();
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
    accepts: () => pane.accepts,
    error: (message) => pane.errors.push(message),
    failed: () => undefined,
    changed: (change) => {
      pane.changes += 1;
      if (pane.dropChanges > 0) {
        pane.dropChanges -= 1;
        return;
      }
      session.showStoreFile(change);
    },
    saved: (saved) => {
      pane.answers += 1;
      const deliver = () => session.storeSaved(saved);
      if (pane.holdConfirmations) {
        heldConfirmations.push(deliver);
      } else {
        deliver();
      }
    },
  });
  base = await store.read(SHA);
  const session = new StoreSession(annotation, host);
  session.restore(true);
  // The marks the file held are shown before the pane is used.
  await settle();

  return {
    session,
    store,
    engineHooks,
    holdConfirmations: () => {
      pane.holdConfirmations = true;
    },
    /** The host's confirmations that were held reach the viewer now. */
    releaseConfirmations: () => {
      pane.holdConfirmations = false;
      heldConfirmations.splice(0).forEach((deliver) => deliver());
    },
    /** What the viewer says of the files it shows goes unheard by the host until released. */
    holdShown: () => {
      pane.holdShown = true;
    },
    releaseShown: () => {
      pane.holdShown = false;
      heldShown.splice(0).forEach((deliver) => deliver());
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
    retained: () =>
      (
        session as unknown as {
          unconfirmedSaves?: ReadonlyMap<number, unknown>;
        }
      ).unconfirmedSaves?.size ?? 0,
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
  one.session.storeSaved({ load: LOAD + 1, sha256: SHA, save, kept: true });
  one.session.storeSaved({
    load: LOAD,
    sha256: "b".repeat(64),
    save,
    kept: true,
  });
  await settle();
  assert.equal(one.base(), undefined);

  one.releaseConfirmations();
  await settle();
  assert.deepEqual(await marksIn(one.base()), ["uuid-m=old note"]);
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

test(
  "a note both panes changed at once ends the same in both and the file, and the next change holds",
  {
    todo: "Not fixed here: the panes agree, but the next change in pane 1 to the other value is lost in the file. Main loses it too, and its panes disagree sooner.",
  },
  async () => {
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
  },
);

test(
  "a mark pane 1 deleted while pane 2 saved another stays deleted",
  { todo: "Not fixed here: main ends the same way." },
  async () => {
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
  },
);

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
  one.holdShown();
  const marks = Array.from({ length: 17 }, (_, index) => ({
    nm: `uuid-x${index}`,
    contents: "x",
  }));
  for (const mark of marks) {
    two.create(mark);
    await settle();
  }
  one.releaseShown();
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

test(
  "a mark pane 1 deleted while it was showing pane 2's file is not brought back by that file",
  { todo: "Not fixed here: showStoreFile is main's." },
  async () => {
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
  },
);

// The viewer deletes the old note before importing the new one, and an import
// that fails leaves its base saying the old note was there: its next save
// deletes the note pane 2 changed. On main this is so for a note that came
// with the file; a note pane 1 made itself was out of its base, so it was safe.
for (const origin of ["came with the file", "pane 1 made itself"]) {
  test(
    `a note pane 2 changed, which pane 1 could not show, is not deleted from the file by pane 1's next save: it ${origin}`,
    {
      todo:
        origin === "came with the file"
          ? "Not fixed here: showStoreFile is main's, and a note from the file is lost on main too."
          : "Worse than main, which keeps this note: its base does not hold a mark the pane made itself. Inherited from the first commit of this branch, not fixed here.",
    },
    async () => {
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
    },
  );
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

test(
  "a mark deleted in one pane and changed in another, then deleted in a third, ends deleted everywhere",
  {
    todo: "Not fixed here: one pane still shows the mark. Main has two such panes.",
  },
  async () => {
    const { file, one, two, three } = await threePanes();
    one.create(M);
    await settle();
    one.remove(M.nm);
    two.edit(M.nm, "C");
    three.remove(M.nm);
    await settle();
    await assertAgree(file, one, two, three);
  },
);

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

test("a PDF whose annotation file is a version 1 one: a mark one pane made and deleted is not back in the other's save", async () => {
  const { file, files } = annotationFile();
  file.text = '{"version":1,"annotations":[]}';
  const one = await openPane(files, 1);
  const two = await openPane(files, 2);
  two.create(N);
  await settle();
  two.remove(N.nm);
  await settle();
  one.create({ nm: "uuid-z", contents: "Z" });
  await settle();
  assert.deepEqual(await stateOf(file, one, two), {
    disk: ["uuid-z=Z"],
    shown: [["uuid-z=Z"], ["uuid-z=Z"]],
  });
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

test("a save the host refused, or had nowhere to keep, is answered and held for nothing", async () => {
  const refused = await openPane(annotationFile().files, 1);
  refused.refuseSaves();
  const nowhere = await openPane(annotationFile(false).files, 1);
  for (const pane of [refused, nowhere]) {
    for (let edit = 0; edit < 20; edit++) {
      pane.create({ nm: `uuid-x${edit}`, contents: "x" });
      await settle();
    }
    assert.equal(pane.retained(), 0);
    assert.equal(pane.answers(), 20);
  }
  assert.equal(nowhere.errors().length, 1);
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
