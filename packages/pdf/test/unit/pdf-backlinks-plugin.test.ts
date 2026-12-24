/**
 * Plugin pdfBacklinks, run as written against a fake VS Code: when each open
 * viewer is sent its backlinks, and what `find_notes_citing_pdf` reads. Which
 * notes the vaults answer with is tested at the root (test/unit/pdf-vaults.test.ts).
 */
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import * as backlinkNoteUri from "../../src/shared/backlink-note-uri";
import * as noteWindow from "../../src/shared/note-window";
import * as backlinkIndex from "../../src/shared/pdf-backlink-index";
import type { BacklinkLookup } from "../../src/extension/plugins/pdfBacklinks/lookup";
import type { PdfLinks, PdfVaults } from "../../src/extension/plugins/services";
import { loadModule } from "./support/load-module";

class Uri {
  constructor(readonly path: string) {}
  static parse(value: string): Uri {
    return new Uri(new URL(value).pathname);
  }
  get scheme(): string {
    return "file";
  }
  toString(): string {
    return `file://${this.path}`;
  }
}

/** Listeners, each removed by disposing what subscribing returned. */
function emitter() {
  const listeners = new Set<() => void>();
  return {
    listeners,
    event: (listener: () => void) => {
      listeners.add(listener);
      return { dispose: () => void listeners.delete(listener) };
    },
    fire: () => [...listeners].forEach((listener) => listener()),
  };
}

function fakePanel(file: string, view: object | undefined) {
  const changed = emitter();
  const closed = emitter();
  /** Every `hits` the viewer was given, oldest first. */
  const received: backlinkIndex.PdfBacklinkHit[][] = [];
  return {
    viewId: file,
    uri: new Uri(file),
    view,
    received,
    changed,
    onDidChange: changed.event,
    webviewPanel: { onDidDispose: closed.event },
    close: closed.fire,
    backlinks: {
      set: (hits: backlinkIndex.PdfBacklinkHit[]) => received.push(hits),
    },
    /** The viewer reports the page it shows. */
    show() {
      this.view = { page: 1 };
      changed.fire();
    },
  };
}
type FakePanel = ReturnType<typeof fakePanel>;

/** One note's link to the PDF, in the vault `/A` or outside every vault. */
function linksFrom(pdfUri: string, page: number): PdfLinks {
  const file = new URL(pdfUri).pathname;
  const isInside = file.startsWith("/A/");
  const target = isInside
    ? `/${file.slice(3)}#page=${page}`
    : `${file}#page=${page}`;
  return {
    ...(isInside ? { path: file.slice(3) } : {}),
    notes: [
      {
        noteUri: "file:///A/notes/n.md",
        notePath: "notes/n.md",
        links: [{ target, linkOffset: 7 }],
      },
    ],
  };
}

function launch(options: {
  viewers?: FakePanel[];
  noteOpener?: {
    open(uri: string, offset: number, column?: number): Promise<boolean>;
  };
  /** Editor groups, each the notes it has tabs for; it shows the last. */
  groups?: { viewColumn: number; notes: string[] }[];
  /** Each note's live text, by path. */
  documents?: Record<string, string>;
}) {
  const foldersChanged = emitter();
  const vaultsChanged = emitter();
  const opened = emitter();
  const vscode = {
    Uri,
    Disposable: {
      from: (...items: { dispose(): void }[]) => ({
        dispose: () => items.forEach((item) => item.dispose()),
      }),
    },
    window: {
      tabGroups: {
        all: (options.groups ?? []).map(({ viewColumn, notes }) => ({
          viewColumn,
          tabs: notes.map((note) => ({ input: { uri: new Uri(note) } })),
          activeTab: { input: { uri: new Uri(notes.at(-1)!) } },
        })),
      },
    },
    workspace: {
      getWorkspaceFolder: (uri: Uri) =>
        uri.path.startsWith("/A/") ? { uri: new Uri("/A") } : undefined,
      asRelativePath: (uri: Uri) =>
        uri.path.startsWith("/A/")
          ? path.posix.relative("/A", uri.path)
          : uri.path,
      onDidChangeWorkspaceFolders: foldersChanged.event,
      openTextDocument: async (uri: Uri) => {
        const text = options.documents?.[uri.path];
        if (text === undefined) {
          throw new Error("no such note");
        }
        return { getText: () => text };
      },
    },
  };
  const source = (file: string) =>
    new URL(`../../src/extension/${file}`, import.meta.url);
  const workspaceFiles = loadModule(source("workspace-files.ts"), { vscode });
  const lookup = loadModule(source("plugins/pdfBacklinks/lookup.ts"), {
    vscode,
    "../../../shared/pdf-backlink-index": backlinkIndex,
    "../../workspace-files": workspaceFiles,
  });
  const openNote = loadModule(source("plugins/pdfBacklinks/open-note.ts"), {
    vscode,
    "../../../shared/backlink-note-uri": backlinkNoteUri,
  });
  const previewNote = loadModule(
    source("plugins/pdfBacklinks/preview-note.ts"),
    {
      vscode,
      "../../../shared/note-window": noteWindow,
      "./open-note": openNote,
    },
  );
  const { pdfBacklinksPlugin } = loadModule(
    source("plugins/pdfBacklinks/plugin.ts"),
    {
      vscode,
      "./open-note": openNote,
      "./preview-note": previewNote,
      "./manifest": { default: { id: "pdfBacklinks" } },
      "./lookup": lookup,
    },
  ) as { pdfBacklinksPlugin: { apply(ctx: unknown): void } };

  /** The PDFs the vaults were asked about, in order. */
  const asked: string[] = [];
  /** How the vaults answer; a test replaces it to delay or change an answer. */
  const vaults = {
    linksTo: async (pdfUri: string): Promise<PdfLinks> => linksFrom(pdfUri, 1),
  };
  const pdfVaults: PdfVaults = {
    linksTo: (pdfUri) => {
      asked.push(pdfUri);
      return vaults.linksTo(pdfUri);
    },
    onChange: (listener) => {
      const subscription = vaultsChanged.event(listener);
      return subscription.dispose;
    },
  };
  const panels = [...(options.viewers ?? [])];
  const owned: (() => void)[] = [];
  const own = (item: { dispose(): void } | (() => void)) => {
    let isDisposed = false;
    const dispose = () => {
      if (!isDisposed) {
        isDisposed = true;
        if (typeof item === "function") {
          item();
        } else {
          item.dispose();
        }
      }
    };
    owned.push(dispose);
    return dispose;
  };
  const handlers: Record<
    string,
    (panel: unknown, message: object) => Promise<void>
  > = {};
  let provided!: BacklinkLookup;
  pdfBacklinksPlugin.apply({
    logger: {
      warn: (message: string, error: unknown) =>
        assert.fail(message + String(error)),
    },
    pdfVaults,
    effect: (start: () => () => void) => own(start()),
    acquire: (_kind: string, item: { dispose(): void }) => own(item),
    own: (item: { dispose(): void }) => {
      own(item);
      return item;
    },
    pdfPanels: {
      all: panels,
      onDidOpen: (listener: (panel: FakePanel) => void) =>
        opened.event(() => listener(panels.at(-1)!)),
      handle: (type: string, handler: (typeof handlers)[string]) => {
        handlers[type] = handler;
        return { dispose: () => undefined };
      },
    },
    pdfNoteOpener: options.noteOpener,
    provide: (_service: string, value: BacklinkLookup) => {
      provided = value;
    },
  });
  return {
    asked,
    vaults,
    lookup: provided,
    /** A vault reports a change. */
    change: vaultsChanged.fire,
    changeFolders: foldersChanged.fire,
    open: (panel: FakePanel) => {
      panels.push(panel);
      opened.fire();
    },
    clickBacklink: (note: string, linkOffset: number) =>
      handlers.openBacklinkNote!(undefined, {
        noteUri: `file://${note}`,
        linkOffset,
      }),
    /** The viewer asks for a link's text; resolves with what it is sent. */
    preview: async (note: string, linkOffset: number) => {
      const sent: unknown[] = [];
      const panel = {
        backlinks: { answerPreview: (answer: unknown) => sent.push(answer) },
      };
      await handlers.previewNote!(panel, {
        requestId: 3,
        noteUri: `file://${note}`,
        linkOffset,
      });
      // Made in the module's own context: compare its values, not its class.
      return JSON.parse(JSON.stringify(sent)) as unknown[];
    },
    stop: () => owned.forEach((dispose) => dispose()),
  };
}

async function settle(): Promise<void> {
  // Pushes wait for changes to stop coming (`PUSH_DELAY_MS`).
  await new Promise((resolve) => setTimeout(resolve, 300));
  await new Promise((resolve) => setImmediate(resolve));
}

const pages = (panel: FakePanel) =>
  (panel.received.at(-1) ?? []).map((hit) => hit.page);

test("the vaults are asked only once a viewer has its first page", async () => {
  const restored = fakePanel("/A/a.pdf", undefined);
  const app = launch({ viewers: [restored] });
  const later = fakePanel("/A/b.pdf", undefined);
  app.open(later);
  app.change();
  app.changeFolders();
  await settle();
  assert.deepEqual(app.asked, []);
  assert.deepEqual(restored.received, []);
  restored.show();
  await settle();
  assert.deepEqual(app.asked, ["file:///A/a.pdf"]);
  assert.deepEqual(pages(restored), [1]);
  // Later reports of the view, as while scrolling, ask nothing.
  restored.changed.fire();
  restored.changed.fire();
  await settle();
  assert.equal(app.asked.length, 1);
  assert.equal(restored.changed.listeners.size, 0);
  app.stop();
  assert.equal(later.changed.listeners.size, 0);
});

test("a viewer closed before its first page is never asked about", async () => {
  const panel = fakePanel("/A/a.pdf", undefined);
  const app = launch({ viewers: [panel] });
  panel.close();
  assert.equal(panel.changed.listeners.size, 0);
  app.stop();
});

test("vault and folder changes that come together make one push to each viewer", async () => {
  const panel = fakePanel("/A/a.pdf", { page: 1 });
  const app = launch({ viewers: [panel] });
  await settle();
  app.vaults.linksTo = async (pdfUri) => linksFrom(pdfUri, 2);
  app.change();
  app.change();
  app.changeFolders();
  await settle();
  assert.deepEqual(pages(panel), [2]);
  assert.equal(panel.received.length, 2);
  // A viewer in the middle of a reload has no view, and still gets the change.
  panel.view = undefined;
  app.vaults.linksTo = async (pdfUri) => linksFrom(pdfUri, 3);
  app.change();
  await settle();
  assert.deepEqual(pages(panel), [3]);
  // A folder added or removed pushes without a vault's change.
  app.vaults.linksTo = async (pdfUri) => linksFrom(pdfUri, 4);
  app.changeFolders();
  await settle();
  assert.deepEqual(pages(panel), [4]);
  app.stop();
});

function gate() {
  let open!: () => void;
  const opens = new Promise<void>((resolve) => (open = resolve));
  return { opens, open };
}

test("while a vault is being built nothing is shown, and an older answer does not overwrite a newer one", async () => {
  const slow = gate();
  const panel = fakePanel("/A/a.pdf", undefined);
  const app = launch({ viewers: [panel] });
  app.vaults.linksTo = async (pdfUri) => {
    await slow.opens;
    return linksFrom(pdfUri, 1);
  };
  panel.show();
  await settle();
  assert.deepEqual(panel.received, []);
  app.vaults.linksTo = async (pdfUri) => linksFrom(pdfUri, 2);
  app.change();
  await settle();
  assert.deepEqual(pages(panel), [2]);
  slow.open();
  await settle();
  assert.equal(panel.received.length, 1, "the old push is dropped");
  app.stop();
});

test("an answer that arrives after the plugin stopped posts nothing", async () => {
  const slow = gate();
  const panel = fakePanel("/A/a.pdf", { page: 1 });
  const app = launch({});
  app.vaults.linksTo = async (pdfUri) => {
    await slow.opens;
    return linksFrom(pdfUri, 1);
  };
  app.open(panel);
  app.stop();
  slow.open();
  await settle();
  assert.deepEqual(panel.received, []);
});

test("the lookup names each note by its workspace path, inside the workspace and outside it", async () => {
  const app = launch({});
  const [inside] = await app.lookup.hitsFor(new Uri("/A/a.pdf") as never);
  assert.deepEqual(
    [inside?.notePath, inside?.pdfKey, inside?.linkOffset],
    ["notes/n.md", "a.pdf", 7],
  );
  const [outside] = await app.lookup.hitsFor(new Uri("/out/b.pdf") as never);
  assert.deepEqual(
    [outside?.notePath, outside?.pdfKey],
    ["notes/n.md", "/out/b.pdf"],
  );
  app.stop();
});

test("a note of a nested vault is named by its workspace path, not its vault path", async () => {
  const app = launch({});
  app.vaults.linksTo = async () => ({
    path: "a.pdf",
    notes: [
      {
        noteUri: "file:///A/v/notes/n.md",
        notePath: "notes/n.md",
        links: [{ target: "/a.pdf#page=1", linkOffset: 7 }],
      },
    ],
  });
  const [hit] = await app.lookup.hitsFor(new Uri("/A/v/a.pdf") as never);
  assert.deepEqual([hit?.notePath, hit?.pdfKey], ["v/notes/n.md", "a.pdf"]);
  app.stop();
});

test("a clicked backlink opens its note where it already shows, else beside the PDF", async () => {
  const opened: unknown[][] = [];
  const app = launch({
    groups: [
      { viewColumn: 1, notes: ["/A/shown.md", "/A/behind.md", "/A/pdf.pdf"] },
      { viewColumn: 2, notes: ["/A/shown.md"] },
    ],
    noteOpener: {
      open: async (...args) => {
        opened.push(args);
        return true;
      },
    },
  });
  await app.clickBacklink("/A/shown.md", 7);
  await app.clickBacklink("/A/behind.md", 3);
  await app.clickBacklink("/A/other.md", 0);
  assert.deepEqual(opened, [
    ["file:///A/shown.md", 7, 2],
    ["file:///A/behind.md", 3, 1],
    ["file:///A/other.md", 0, undefined],
  ]);
  app.stop();
});

test("a link's text is the note's live text, from a trusted note only", async () => {
  const app = launch({
    documents: { "/A/n.md": "see [a](a.pdf)", "/B/n.md": "secret" },
  });
  assert.deepEqual(await app.preview("/A/n.md", 4), [
    { requestId: 3, text: "see [a](a.pdf)", offset: 4, atStart: true },
  ]);
  // Outside the workspace, not a note, or gone: nothing is read or sent.
  assert.deepEqual(await app.preview("/B/n.md", 0), []);
  assert.deepEqual(await app.preview("/A/key.pem", 0), []);
  assert.deepEqual(await app.preview("/A/gone.md", 0), []);
  app.stop();
});
