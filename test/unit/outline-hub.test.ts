import test from "node:test";
import assert from "node:assert/strict";
import type {
  OutlineSide,
  TreeHandle,
  TreeNode,
  TreeSource,
} from "@workshop/markdown/host";
import { OutlineHubImpl } from "../../src/outline/hub";

const VIEW_ID = "vscodian.markdown.outline";
const WAITING = "Open a note or PDF in VSCodian to see its outline.";

/** The one native view: what the hub told it, and what the sides asked of it. */
function fakeTree() {
  const reveals: { node: TreeNode; expand?: unknown; select?: unknown }[] = [];
  const visibility = new Set<(visible: boolean) => void>();
  const tree = {
    visible: true,
    message: undefined as string | undefined,
    refreshes: 0,
    collapsed: 0,
    reveals,
    keepsExpansion: true,
    refresh() {
      tree.refreshes++;
    },
    setMessage(message: string | undefined) {
      tree.message = message;
    },
    async reveal(
      node: TreeNode,
      options?: { expand?: unknown; select?: unknown },
    ) {
      reveals.push({ node, ...options });
    },
    async expand() {},
    async collapse() {},
    async collapseAll() {
      tree.collapsed++;
    },
    onVisibilityChanged(listener: (visible: boolean) => void) {
      visibility.add(listener);
      return () => visibility.delete(listener);
    },
    setVisible(visible: boolean) {
      tree.visible = visible;
      for (const listener of visibility) {
        listener(visible);
      }
    },
    dispose() {},
  };
  return tree;
}

/** The rows a product offers: a note's headings, a PDF's bookmarks. */
function rowsSource(label: string) {
  const dropped: unknown[] = [];
  const source: TreeSource & { dropped: unknown[] } = {
    dropped,
    roots: () => [
      {
        id: "0",
        label,
        expanded: false,
        command: { id: "open", args: ["n", 9, 1] },
      },
    ],
    children: (node) =>
      node.id === "0" ? [{ id: "0/1", label: `${label} child` }] : [],
    parent: (node) => (node.id === "0/1" ? { id: "0", label } : undefined),
    async drop(dragged, target) {
      dropped.push([dragged.id, target?.id]);
    },
  };
  return source;
}

function harness() {
  let side: OutlineSide | undefined;
  const sideListeners: (() => void)[] = [];
  const contexts: (OutlineSide | undefined)[] = [];
  const executed: string[] = [];
  const tree = fakeTree();
  let merged: TreeSource | undefined;
  const hub = new OutlineHubImpl({
    viewId: VIEW_ID,
    createTree: (source) => {
      merged = source;
      return tree as unknown as TreeHandle;
    },
    activeSide: () => side,
    onDidChangeActiveSide: (listener) => {
      sideListeners.push(listener);
      return () => {};
    },
    setSideContext: (next) => contexts.push(next),
    waitingMessage: () => WAITING,
    execute: async (command) => {
      executed.push(command);
    },
  });
  const note = rowsSource("Intro");
  const pdf = rowsSource("Part One");
  const noteHandle = hub.attach("markdown", note);
  const pdfHandle = hub.attach("pdf", pdf);
  /** A tab change: the hub hears it from the tab groups. */
  const switchTo = (next: OutlineSide | undefined) => {
    side = next;
    for (const listener of sideListeners) {
      listener();
    }
  };
  return {
    hub,
    tree,
    contexts,
    executed,
    note,
    pdf,
    noteHandle,
    pdfHandle,
    switchTo,
    rows: () => merged!.roots(),
    merged: () => merged!,
  };
}

test("the one Outline view shows a note's headings, then a PDF's, then nothing for a code file, then the note again", async () => {
  const h = harness();
  h.switchTo("markdown");
  assert.deepEqual(await h.rows(), [
    {
      id: "markdown:0",
      label: "Intro",
      expanded: false,
      command: { id: "open", args: ["n", 9, 1] },
    },
  ]);
  assert.equal(h.tree.message, undefined);
  h.switchTo("pdf");
  assert.deepEqual(
    (await h.rows()).map((node) => node.id),
    ["pdf:0"],
  );
  h.switchTo(undefined);
  assert.deepEqual(await h.rows(), []);
  assert.equal(h.tree.message, WAITING);
  h.switchTo("markdown");
  assert.deepEqual(
    (await h.rows()).map((node) => node.id),
    ["markdown:0"],
  );
  assert.deepEqual(h.contexts, ["markdown", "pdf", undefined, "markdown"]);
});

test("each side's message shows only while its tab is in front", () => {
  const h = harness();
  h.switchTo("markdown");
  h.noteHandle.setMessage("No headings.");
  assert.equal(h.tree.message, "No headings.");
  h.switchTo("pdf");
  assert.equal(h.tree.message, undefined);
  h.pdfHandle.setMessage("Reading the outline…");
  assert.equal(h.tree.message, "Reading the outline…");
  h.switchTo("markdown");
  assert.equal(h.tree.message, "No headings.");
});

test("a side's reveal, expand and refresh reach the view only while its tab is in front", async () => {
  const h = harness();
  h.switchTo("markdown");
  await h.noteHandle.reveal({ id: "0", label: "Intro" }, { select: true });
  await h.pdfHandle.reveal({ id: "0", label: "Part One" }, { select: true });
  assert.deepEqual(
    h.tree.reveals.map((reveal) => reveal.node.id),
    ["markdown:0"],
  );
  const refreshes = h.tree.refreshes;
  h.pdfHandle.refresh();
  assert.equal(h.tree.refreshes, refreshes);
  h.switchTo("pdf");
  await h.noteHandle.reveal({ id: "0", label: "Intro" }, { select: true });
  await h.pdfHandle.reveal({ id: "0", label: "Part One" }, { select: true });
  assert.deepEqual(
    h.tree.reveals.map((reveal) => reveal.node.id),
    ["markdown:0", "pdf:0"],
  );
});

test("a note's reveals and a PDF's reveals reach the one view only while their own tab is in front", async () => {
  const h = harness();
  // A note in front: its caret moves and its scroll reveals the section it is in.
  h.switchTo("markdown");
  assert.equal(h.noteHandle.visible, true);
  assert.equal(h.pdfHandle.visible, false);
  await h.noteHandle.reveal(
    { id: "0/1", label: "Intro child" },
    { select: true, focus: false },
  );
  // A PDF in front: its scroll follows the bookmark, and the note's handle is inert.
  h.switchTo("pdf");
  assert.equal(h.noteHandle.visible, false);
  assert.equal(h.pdfHandle.visible, true);
  await h.noteHandle.reveal(
    { id: "0/1", label: "Intro child" },
    { select: true },
  );
  await h.pdfHandle.reveal(
    { id: "0/1", label: "Part One child" },
    { select: true, focus: false },
  );
  assert.deepEqual(
    h.tree.reveals.map((reveal) => [reveal.node.id, reveal.select]),
    [
      ["markdown:0/1", true],
      ["pdf:0/1", true],
    ],
  );
});

test("visibility listeners hear about their side's view when the tab changes or the view is hidden", () => {
  const h = harness();
  const heard: [string, boolean][] = [];
  h.noteHandle.onVisibilityChanged((visible) => heard.push(["note", visible]));
  h.pdfHandle.onVisibilityChanged((visible) => heard.push(["pdf", visible]));
  h.switchTo("markdown");
  h.switchTo("pdf");
  h.tree.setVisible(false);
  assert.deepEqual(heard, [
    ["note", true],
    ["note", false],
    ["pdf", true],
    ["pdf", false],
  ]);
});

test("rows keep their side in their ids, so a parent or child stays with its own source", async () => {
  const h = harness();
  h.switchTo("pdf");
  const merged = h.merged();
  assert.deepEqual(await merged.children!({ id: "pdf:0", label: "Part One" }), [
    { id: "pdf:0/1", label: "Part One child" },
  ]);
  assert.deepEqual(merged.parent!({ id: "pdf:0/1", label: "x" }), {
    id: "pdf:0",
    label: "Part One",
  });
  assert.deepEqual(
    await merged.children!({ id: "markdown:0", label: "Intro" }),
    [],
  );
});

test("a drop goes to the note in front, with the ids its own source built", async () => {
  const h = harness();
  h.switchTo("markdown");
  await h.merged().drop!(
    { id: "markdown:0/1", label: "Intro child" },
    { id: "markdown:0", label: "Intro" },
  );
  await h.merged().drop!(
    { id: "pdf:0/1", label: "Part One child" },
    { id: "pdf:0", label: "Part One" },
  );
  assert.deepEqual(h.note.dropped, [["0/1", "0"]]);
  assert.deepEqual(h.pdf.dropped, []);
});

test("toggle hides the one view when it is shown and focuses it otherwise", async () => {
  const h = harness();
  await h.hub.toggle();
  assert.deepEqual(h.executed, [`${VIEW_ID}.removeView`]);
  h.tree.setVisible(false);
  await h.hub.toggle();
  assert.deepEqual(h.executed, [`${VIEW_ID}.removeView`, `${VIEW_ID}.focus`]);
});

test("a side that is disposed stops its rows and clears its message", () => {
  const h = harness();
  h.switchTo("markdown");
  h.noteHandle.setMessage("No headings.");
  h.noteHandle.dispose();
  assert.equal(h.tree.message, WAITING);
});

test("a note's rows, visibility and reveals come back after a PDF in front, and the PDF's never reach the note", async () => {
  const h = harness();
  const heard: boolean[] = [];
  h.noteHandle.onVisibilityChanged((visible) => heard.push(visible));
  h.switchTo("markdown");
  h.switchTo("pdf");
  assert.equal(h.noteHandle.visible, false);
  h.switchTo("markdown");
  assert.equal(h.noteHandle.visible, true);
  assert.deepEqual(heard, [true, false, true]);
  assert.deepEqual(
    (await h.rows()).map((node) => node.id),
    ["markdown:0"],
  );
  await h.noteHandle.reveal(
    { id: "0/1", label: "Intro child" },
    { select: true },
  );
  await h.pdfHandle.reveal({ id: "0", label: "Part One" }, { select: true });
  assert.deepEqual(
    h.tree.reveals.map((reveal) => reveal.node.id),
    ["markdown:0/1"],
  );
});

test("a side that regains the front reports that its open rows were lost, until its next refresh", () => {
  const h = harness();
  h.switchTo("markdown");
  assert.equal(h.noteHandle.keepsExpansion, true);
  h.switchTo("pdf");
  h.switchTo("markdown");
  // The rows left the tree with the PDF's, so the accordion must lay them out again.
  assert.equal(h.noteHandle.keepsExpansion, false);
  h.noteHandle.refresh();
  assert.equal(h.noteHandle.keepsExpansion, true);
});
