import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as Reclaim from "../../../src/host/attachments-explorer-reclaim";
import type * as OptOut from "../../../src/host/reclaim-opt-out";
import { MARKDOWN_EDITOR } from "../../../src/shared/editor-provider";
import { forgetModules } from "../../support/module-cache";

class TabInputCustom {
  constructor(
    readonly uri: FakeUri,
    readonly viewType: string,
  ) {}
}
class FakeUri {
  constructor(readonly path: string) {}
  get fsPath() {
    return this.path;
  }
  toString() {
    return `file://${this.path}`;
  }
  static parse(value: string) {
    return new FakeUri(value.replace(/^file:\/\//, ""));
  }
}

function harness(answer: string | undefined, linked: string[] = []) {
  const note = new TabInputCustom(
    new FakeUri("/v/note.md"),
    MARKDOWN_EDITOR.viewType,
  );
  const group = {
    viewColumn: 1,
    activeTab: undefined as unknown,
    tabs: [] as unknown[],
  };
  const noteTab = { input: note, isPreview: false, group };
  group.tabs.push(noteTab);
  group.activeTab = noteTab;
  let listener: ((event: { opened: unknown[] }) => void) | undefined;
  const closed: unknown[] = [];
  const asked: string[] = [];
  const vscode = {
    TabInputCustom,
    Uri: FakeUri,
    window: {
      tabGroups: {
        all: [group],
        onDidChangeTabs: (callback: typeof listener) => {
          listener = callback;
          return { dispose() {} };
        },
        close: async (tab: unknown) => {
          closed.push(tab);
        },
      },
      showInformationMessage: async (message: string) => {
        asked.push(message);
        return answer;
      },
    },
  };
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/");
  let reclaim: typeof Reclaim;
  let ownOpens: typeof OptOut.ownOpens;
  try {
    reclaim =
      require("../../../src/host/attachments-explorer-reclaim.ts") as typeof Reclaim;
    ({ ownOpens } =
      require("../../../src/host/reclaim-opt-out.ts") as typeof OptOut);
  } finally {
    loader._load = originalLoad;
  }
  const reclaimed: unknown[] = [];
  reclaim.registerAttachmentsExplorerReclaim({
    isLinked: async (note, file) =>
      note === "file:///v/note.md" && linked.includes(file),
    reclaim: async (args) => {
      reclaimed.push(args);
    },
  });
  const open = async (path: string, isPreview = false) => {
    const tab = { input: { uri: new FakeUri(path) }, isPreview, group };
    group.tabs.push(tab);
    group.activeTab = tab;
    listener!({ opened: [tab] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return tab;
  };
  /** The reader goes back to the note's tab. */
  const showNote = () => {
    group.activeTab = noteTab;
    listener!({ opened: [] });
  };
  return {
    open,
    ownOpens,
    showNote,
    closed,
    asked,
    reclaimed,
  };
}

test("an image opened over a note (`code image.png`) stays open unless the reader adds it", async () => {
  const h = harness(undefined);
  await h.open("/v/links-mr.png");
  assert.deepEqual(h.asked, ["Add links-mr.png to note.md as an attachment?"]);
  assert.deepEqual(h.closed, [], "the image tab stays open");
  assert.deepEqual(h.reclaimed, [], "nothing is inserted into the note");
});

test("a file the note links already is opened by its link, without a question", async () => {
  const h = harness("Add to Note", ["file:///v/paper.pdf"]);
  await h.open("/v/paper.pdf");
  assert.deepEqual([h.asked, h.closed, h.reclaimed], [[], [], []]);
  h.showNote();
  await h.open("/v/other.pdf");
  assert.equal(h.asked.length, 1);
});

test("a file opened from a base or a view is not asked about", async () => {
  const h = harness("Add to Note");
  h.ownOpens.allow("file:///v/paper.pdf");
  await h.open("/v/paper.pdf");
  assert.deepEqual([h.asked, h.closed, h.reclaimed], [[], [], []]);
});

test("Add to Note closes the image tab and inserts it, as an Explorer drop did", async () => {
  const h = harness("Add to Note");
  const tab = await h.open("/v/shot.png");
  assert.deepEqual(h.closed, [tab]);
  assert.deepEqual(h.reclaimed, [
    {
      resourceUri: "file:///v/shot.png",
      column: 1,
      vscodianUri: "file:///v/note.md",
    },
  ]);
});

test("a preview open or a note is not offered", async () => {
  const h = harness("Add to Note");
  await h.open("/v/preview.png", true);
  await h.open("/v/other.md");
  assert.deepEqual(h.asked, []);
  assert.deepEqual(h.reclaimed, []);
});

test("one file over one note is asked about once, however often it is opened", async () => {
  const h = harness(undefined);
  await h.open("/v/paper.pdf");
  h.showNote();
  await h.open("/v/paper.pdf");
  h.showNote();
  h.showNote();
  await h.open("/v/other.pdf");
  assert.deepEqual(h.asked, [
    "Add paper.pdf to note.md as an attachment?",
    "Add other.pdf to note.md as an attachment?",
  ]);
});
