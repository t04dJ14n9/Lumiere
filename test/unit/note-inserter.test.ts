import test from "node:test";
import assert from "node:assert/strict";
import type { MarkdownWorkshopApi } from "@workshop/markdown/host";
import { createNoteInserter, type Workbench } from "../../src/note-inserter";

interface FakeUri {
  scheme: string;
  toString(): string;
}

const uri = (path: string, scheme = "file"): FakeUri => ({
  scheme,
  toString: () => `${scheme}://${path}`,
});

class TabInputText {
  constructor(readonly uri: FakeUri) {}
}

class TabInputTextDiff {
  constructor(readonly modified: FakeUri) {}
}

/** A workbench with text editors over CRLF notes, and VSCodian's editors. */
function workbench(notes: Record<string, string>) {
  let onText: (editor: unknown) => void = () => undefined;
  let onActive: (editor: unknown) => void = () => undefined;
  const opened: string[] = [];
  const editors = Object.fromEntries(
    Object.entries(notes).map(([path, initial]) => {
      const note = { text: initial, edits: 0 };
      const lines = () => note.text.split("\r\n");
      const editor = {
        note,
        document: {
          uri: uri(path),
          languageId: "markdown",
          eol: 2,
          getText: () => note.text,
          offsetAt: ({
            line,
            character,
          }: {
            line: number;
            character: number;
          }) =>
            lines()
              .slice(0, line)
              .reduce((sum, text) => sum + text.length + 2, 0) + character,
        },
        selection: { active: { line: 0, character: 0 } } as {
          active: { line: number; character: number };
        },
        async edit(change: (builder: object) => void) {
          note.edits++;
          change({
            replace: (
              range: { from: never; to: never },
              insert: string,
            ): void => {
              const at = editor.document.offsetAt;
              note.text =
                note.text.slice(0, at(range.from)) +
                insert.replace(/\n/g, "\r\n") +
                note.text.slice(at(range.to));
            },
          });
          return true;
        },
        revealRange: () => undefined,
      };
      return [path, editor];
    }),
  );
  const tabs: {
    input: TabInputText | TabInputTextDiff;
    group: { viewColumn: number };
    isPreview: boolean;
  }[] = Object.keys(notes).map((path) => ({
    input: new TabInputText(uri(path)),
    group: { viewColumn: 1 },
    isPreview: false,
  }));
  const shown: object[] = [];
  const vscodian: { editorId: string; uri: FakeUri; viewColumn: number }[] = [];
  const written: string[] = [];
  const fake = {
    window: {
      activeTextEditor: undefined,
      onDidChangeActiveTextEditor: (listener: typeof onText) => {
        onText = listener;
      },
      tabGroups: { all: [{ tabs }], activeTabGroup: { viewColumn: 9 } },
      showTextDocument: async (document: { uri: FakeUri }, options: object) => {
        shown.push(options);
        const path = document.uri.toString().slice("file://".length);
        opened.push(path);
        return editors[path];
      },
    },
    workspace: {
      fs: { isWritableFileSystem: () => undefined },
      openTextDocument: async (target: FakeUri) =>
        editors[target.toString().slice("file://".length)]!.document,
    },
    Position: class {
      constructor(
        readonly line: number,
        readonly character: number,
      ) {}
    },
    Range: class {
      constructor(
        readonly from: unknown,
        readonly to: unknown,
      ) {}
    },
    Selection: class {
      constructor(
        readonly anchor: unknown,
        readonly active: unknown,
      ) {}
    },
    EndOfLine: { LF: 1, CRLF: 2 },
    TabInputText,
    TabInputTextDiff,
  };
  let active: (typeof vscodian)[number] | undefined;
  const api = {
    getActiveEditor: () => active,
    getEditors: () => vscodian,
    onDidChangeActiveEditor: (listener: typeof onActive) => {
      onActive = listener;
    },
    onDidChangeSelection: () => undefined,
  } as unknown as MarkdownWorkshopApi;
  const inserter = createNoteInserter(fake as unknown as Workbench, {
    api: () => api,
    insert: async (editorId) => {
      written.push(editorId);
      return true;
    },
  });
  inserter.watch();
  inserter.follow(api);
  return {
    inserter,
    editors,
    tabs,
    written,
    opened,
    shown,
    focusText: (path: string, viewColumn = 1) =>
      onText(Object.assign(editors[path]!, { viewColumn })),
    focusVSCodian: (editorId: string, path: string, viewColumn = 1) => {
      active = { editorId, uri: uri(path), viewColumn };
      vscodian.push(active);
      onActive(active);
    },
    leaveForPdf: (viewColumn = 9) => {
      fake.window.tabGroups.activeTabGroup = { viewColumn };
      active = undefined;
      onActive(undefined);
      onText(undefined);
    },
  };
}

test("with no note used yet there is nowhere to write, whatever is open", async () => {
  const { inserter, opened, written } = workbench({ "/a.md": "A" });
  assert.equal(await inserter.insert("> q\n"), false);
  assert.deepEqual([...opened, ...written], []);
});

test("a text editor used last gets one edit that keeps its CRLF", async () => {
  const bench = workbench({ "/a.md": "One\r\nTwo", "/b.md": "B" });
  bench.focusText("/a.md");
  bench.editors["/a.md"]!.selection = { active: { line: 1, character: 1 } };
  bench.leaveForPdf();
  assert.equal(await bench.inserter.insert("> q\n\n[p](x)\n"), true);
  assert.equal(
    bench.editors["/a.md"]!.note.text,
    "One\r\nTwo\r\n\r\n> q\r\n\r\n[p](x)\r\n",
  );
  assert.equal(bench.editors["/a.md"]!.note.edits, 1);
  assert.deepEqual(
    { ...bench.editors["/a.md"]!.selection.active },
    {
      line: 6,
      character: 0,
    },
  );
  assert.equal(bench.editors["/b.md"]!.note.edits, 0);
});

test("the note used last wins, in either editor", async () => {
  const bench = workbench({ "/a.md": "A" });
  bench.focusText("/a.md");
  bench.focusVSCodian("e1", "/b.md");
  bench.leaveForPdf();
  assert.equal(await bench.inserter.insert("x\n"), true);
  assert.deepEqual(bench.written, ["e1"]);
  bench.focusText("/a.md");
  bench.leaveForPdf();
  await bench.inserter.insert("x\n");
  assert.deepEqual(bench.written, ["e1"]);
  assert.equal(bench.editors["/a.md"]!.note.edits, 1);
});

test("once the note used last is closed, no other note is written", async () => {
  const bench = workbench({ "/a.md": "A" });
  bench.focusText("/a.md");
  bench.tabs.length = 0;
  assert.equal(await bench.inserter.insert("x\n"), false);
  assert.equal(bench.editors["/a.md"]!.note.edits, 0);
});

test("a note open in two groups is written in the one used last", async () => {
  const bench = workbench({ "/a.md": "A" });
  bench.tabs.push({ ...bench.tabs[0]!, group: { viewColumn: 2 } });
  bench.focusText("/a.md", 2);
  bench.leaveForPdf();
  assert.equal(await bench.inserter.insert("x\n"), true);
  assert.deepEqual(bench.shown, [{ viewColumn: 2, preview: false }]);
});

test("the note's editor behind the PDF is left there when another is open", async () => {
  const bench = workbench({ "/a.md": "A" });
  bench.focusVSCodian("left", "/b.md", 1);
  bench.focusVSCodian("behind", "/b.md", 2);
  bench.leaveForPdf(2);
  await bench.inserter.insert("x\n");
  assert.deepEqual(bench.written, ["left"]);
  bench.tabs.push({ ...bench.tabs[0]!, group: { viewColumn: 2 } });
  bench.focusText("/a.md", 2);
  bench.leaveForPdf(2);
  await bench.inserter.insert("x\n");
  assert.deepEqual(bench.shown, [{ viewColumn: 1, preview: false }]);
  // With no other, the one behind the PDF comes forward.
  bench.tabs.shift();
  await bench.inserter.insert("x\n");
  assert.deepEqual(bench.shown.at(-1), { viewColumn: 2, preview: false });
});

test("a note used in a diff is written, and the diff stays", async () => {
  const bench = workbench({ "/a.md": "A" });
  bench.tabs[0] = {
    input: new TabInputTextDiff(uri("/a.md")),
    group: { viewColumn: 2 },
    isPreview: true,
  };
  bench.focusText("/a.md", 2);
  bench.leaveForPdf();
  assert.equal(await bench.inserter.insert("x\n"), true);
  assert.deepEqual(bench.shown, [{ viewColumn: 2, preview: false }]);
  assert.equal(bench.editors["/a.md"]!.note.edits, 1);
});
