import assert from "node:assert/strict";
import test from "node:test";
import {
  SHOW_COMMAND,
  VIEW_ID,
} from "../../../src/plugins/footnotesView/commands";
import { metadata } from "../../../src/markdown/metadata";
import { footnotesFixture, ROOT, tick, uriOf, wait } from "./fixture";

const NOTE = "Read [^a] and [^b].\n\n[^a]: Alpha\n[^b]: Beta\n";

test("the view and Show Footnotes exist before any editor opens, and Show focuses the view", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  assert.ok(fixture.fake.trees.has(VIEW_ID));
  await fixture.fake.commands.get(SHOW_COMMAND)!();
  assert.deepEqual(fixture.executed, [[`${VIEW_ID}.focus`]]);
  await fixture.root.dispose();
});

test("a hidden view reads nothing, and showing it lists the active note", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE }, { visible: false });
  await fixture.activate("A.md");
  fixture.root.emit("vault/changed", ROOT, { type: "modify", path: "A.md" });
  await wait(350);
  assert.deepEqual(fixture.located, []);
  assert.equal(fixture.refreshes, 0);
  fixture.tree().show(true);
  await tick();
  await tick();
  assert.deepEqual(
    (await fixture.roots()).map((row) => row.label),
    ["1. Alpha", "2. Beta"],
  );
  await fixture.root.dispose();
});

test("only a change to the listed note refreshes the view", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE, "B.md": NOTE });
  await fixture.activate("A.md");
  const before = fixture.refreshes;
  fixture.root.emit("vault/changed", ROOT, { type: "modify", path: "B.md" });
  fixture.root.emit("vault/changed", "memory:///other", {
    type: "modify",
    path: "A.md",
  });
  await wait(350);
  assert.equal(fixture.refreshes, before);
  await fixture.publish("A.md", "New[^c].\n\n[^c]: Gamma\n");
  assert.equal(fixture.refreshes, before + 1);
  assert.deepEqual(
    (await fixture.roots()).map((row) => row.label),
    ["1. Gamma"],
  );
  await fixture.root.dispose();
});

test("a tab switch discards the earlier note's slower lookup", async () => {
  const fixture = await footnotesFixture({
    "A.md": "a[^x]\n\n[^x]: from A\n",
    "B.md": "b[^y]\n\n[^y]: from B\n",
  });
  let release!: () => void;
  fixture.holds.set(
    uriOf("A.md"),
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  await fixture.activate("A.md");
  await fixture.activate("B.md");
  release();
  await tick();
  await tick();
  assert.deepEqual(
    (await fixture.roots()).map((row) => row.label),
    ["1. from B"],
  );
  await fixture.root.dispose();
});

test("two notes that look the same keep their own rows and jumps", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE, "B.md": NOTE });
  await fixture.activate("A.md");
  const rowsOfA = await fixture.roots();
  await fixture.activate("B.md");
  const rowsOfB = await fixture.roots();
  assert.deepEqual(
    rowsOfA.map((row) => row.label),
    rowsOfB.map((row) => row.label),
  );
  for (const [index, row] of rowsOfB.entries()) {
    assert.notEqual(row.id, rowsOfA[index]!.id);
  }
  await fixture.click(rowsOfB[0]!);
  await fixture.click(rowsOfA[0]!);
  assert.deepEqual(fixture.memory.opened, [
    { uri: uriOf("B.md"), offset: NOTE.indexOf("[^a]:") },
  ]);
  await fixture.root.dispose();
});

test("a click jumps to the definition the row lists", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  await fixture.activate("A.md");
  const [, beta] = await fixture.roots();
  await fixture.click(beta!);
  assert.deepEqual(fixture.memory.opened, [
    { uri: uriOf("A.md"), offset: NOTE.indexOf("[^b]:") },
  ]);
  await fixture.root.dispose();
});

test("a click before the index has seen an edit refreshes the view instead of jumping", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  await fixture.activate("A.md");
  const [alpha] = await fixture.roots();
  fixture.edit("A.md", `A new first line.\n${NOTE}`);
  const before = fixture.refreshes;
  await fixture.click(alpha!);
  assert.deepEqual(fixture.memory.opened, []);
  assert.equal(fixture.refreshes, before + 1);
  await fixture.root.dispose();
});

test("a parse of older text published after a newer edit does not jump to its offsets", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  await fixture.activate("A.md");
  const edited = `A new first line.\n${NOTE}`;
  fixture.edit("A.md", edited);
  // The parse that was running when the edit came publishes the old text's footnotes.
  await fixture.publish("A.md", NOTE);
  const [stale] = await fixture.roots();
  await fixture.click(stale!);
  assert.deepEqual(fixture.memory.opened, []);
  await fixture.publish("A.md", edited);
  const [current] = await fixture.roots();
  await fixture.click(current!);
  assert.deepEqual(fixture.memory.opened, [
    { uri: uriOf("A.md"), offset: edited.indexOf("[^a]:") },
  ]);
  await fixture.root.dispose();
});

test("a stale parse whose offset still holds the same marker does not jump", async () => {
  const before = "^[alpha]\n";
  const edited = "^[other] ^[alpha]\n";
  const fixture = await footnotesFixture({ "A.md": before });
  await fixture.activate("A.md");
  fixture.edit("A.md", edited);
  await fixture.publish("A.md", before);
  const [alpha] = await fixture.roots();
  assert.equal(alpha!.label, "1. alpha");
  await fixture.click(alpha!);
  assert.deepEqual(fixture.memory.opened, []);
  await fixture.root.dispose();
});

test("a click between a parse's publication and the view's refresh does not use the older list", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  await fixture.activate("A.md");
  const [alpha] = await fixture.roots();
  const edited = `A new first line.\n${NOTE}`;
  fixture.edit("A.md", edited);
  fixture.memory.index.setMetadata("A.md", metadata(edited), edited, edited);
  await fixture.click(alpha!);
  assert.deepEqual(fixture.memory.opened, []);
  const [current] = await fixture.roots();
  await fixture.click(current!);
  assert.deepEqual(fixture.memory.opened, [
    { uri: uriOf("A.md"), offset: edited.indexOf("[^a]:") },
  ]);
  await fixture.root.dispose();
});

test("returning to the listed note while another note's lookup is pending keeps the listed note", async () => {
  const fixture = await footnotesFixture({
    "A.md": "a[^x]\n\n[^x]: from A\n",
    "B.md": "b[^y]\n\n[^y]: from B\n",
  });
  await fixture.activate("A.md");
  let release!: () => void;
  fixture.holds.set(
    uriOf("B.md"),
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  await fixture.activate("B.md");
  await fixture.activate("A.md");
  release();
  await tick();
  await tick();
  assert.deepEqual(
    (await fixture.roots()).map((row) => row.label),
    ["1. from A"],
  );
  await fixture.root.dispose();
});

test("expanded footnotes share one read of the note per list", async () => {
  const text = "one[^a] two[^b]\nthree[^a] four[^b]\n\n[^a]: A\n[^b]: B\n";
  const fixture = await footnotesFixture({ "A.md": text });
  await fixture.activate("A.md");
  let reads = 0;
  const read = fixture.memory.vaults.text;
  fixture.memory.vaults.text = async (uri) => {
    reads++;
    return read(uri);
  };
  const rows = await fixture.roots();
  const children = await Promise.all(rows.map((row) => fixture.children(row)));
  assert.deepEqual(
    children.map((lines) => lines.map((line) => line.label)),
    [
      ["Line 1", "Line 2"],
      ["Line 1", "Line 2"],
    ],
  );
  assert.equal(reads, 1);
  await fixture.root.dispose();
});

test("a row of a note no longer active does not jump", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE, "B.md": NOTE });
  await fixture.activate("A.md");
  const [alpha] = await fixture.roots();
  fixture.fake.setActive(uriOf("B.md"));
  await fixture.click(alpha!);
  assert.deepEqual(fixture.memory.opened, []);
  await fixture.root.dispose();
});

test("two definitions with one label each open their own place", async () => {
  const text = "x[^a]\n\n[^a]: first\n\n[^a]: second\n";
  const fixture = await footnotesFixture({ "A.md": text });
  await fixture.activate("A.md");
  const rows = await fixture.roots();
  assert.deepEqual(
    rows.map((row) => [row.label, row.description]),
    [
      ["1. second", "[^a]"],
      ["first", "[^a] · not referenced"],
    ],
  );
  assert.equal(new Set(rows.map((row) => row.id)).size, 2);
  for (const row of rows) {
    await fixture.click(row);
  }
  assert.deepEqual(
    fixture.memory.opened.map((jump) => jump.offset),
    [text.indexOf("[^a]: second"), text.indexOf("[^a]: first")],
  );
  await fixture.root.dispose();
});

test("a footnote referenced twice lists each reference by line, each opening it", async () => {
  const text = "one[^a]\ntwo\nthree[^a]\n\n[^a]: body\n";
  const fixture = await footnotesFixture({ "A.md": text });
  await fixture.activate("A.md");
  const [row] = await fixture.roots();
  assert.equal(row!.expanded, false);
  const references = await fixture.children(row!);
  assert.deepEqual(
    references.map((reference) => reference.label),
    ["Line 1", "Line 3"],
  );
  await fixture.click(references[1]!);
  assert.deepEqual(fixture.memory.opened, [
    { uri: uriOf("A.md"), offset: text.indexOf("[^a]", 8) },
  ]);
  await fixture.root.dispose();
});

test("the view says why it lists nothing", async () => {
  const fixture = await footnotesFixture({ "A.md": "No notes here.\n" });
  await fixture.activate(undefined);
  fixture.tree().show(false);
  fixture.tree().show(true);
  await tick();
  assert.equal(fixture.tree().message, "Open a note to see its footnotes.");
  await fixture.activate("A.md");
  assert.equal(fixture.tree().message, "This note has no footnotes.");
  fixture.fake.setActive("file:///elsewhere/Loose.md");
  await tick();
  await tick();
  assert.equal(
    fixture.tree().message,
    "Footnotes are listed for notes in a workspace folder.",
  );
  assert.deepEqual(await fixture.roots(), []);
  await fixture.root.dispose();
});

test("a note the index has not parsed yet is listed once its parse is published", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  fixture.memory.index.setMetadata("A.md", undefined);
  await fixture.activate("A.md");
  assert.equal(fixture.tree().message, "Reading the note's footnotes…");
  await fixture.publish("A.md", NOTE);
  assert.equal(fixture.tree().message, undefined);
  assert.equal((await fixture.roots()).length, 2);
  await fixture.root.dispose();
});

test("a note in VS Code's text editor is revealed there", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  fixture.showAsText("A.md");
  await fixture.activate("A.md");
  const [alpha] = await fixture.roots();
  await fixture.click(alpha!);
  assert.deepEqual(fixture.revealedAsText, [
    { uri: uriOf("A.md"), offset: NOTE.indexOf("[^a]:") },
  ]);
  assert.deepEqual(fixture.memory.opened, []);
  await fixture.root.dispose();
});

test("with Links off for the note, a click says why it cannot jump", async () => {
  const fixture = await footnotesFixture({ "A.md": NOTE });
  fixture.openPanel("A.md");
  fixture.links.enabled = false;
  await fixture.activate("A.md");
  const [alpha] = await fixture.roots();
  await fixture.click(alpha!);
  assert.deepEqual(fixture.memory.opened, []);
  assert.deepEqual(fixture.informs, [
    "The Footnotes view jumps to footnotes through the Links plugin, which is off for this note.",
  ]);
  await fixture.root.dispose();
});

// Fails until fix/footnotes-crlf lands: metadata finds no footnote in a CRLF note.
test(
  "a CRLF note's footnote opens at its offset in the file",
  { skip: "needs fix/footnotes-crlf" },
  async () => {
    const text = "Read [^a].\r\n\r\n[^a]: body\r\n    more\r\n";
    const fixture = await footnotesFixture({ "A.md": text });
    await fixture.activate("A.md");
    const [row] = await fixture.roots();
    assert.ok(row, "the CRLF note's footnote is listed");
    await fixture.click(row);
    assert.deepEqual(fixture.memory.opened, [
      { uri: uriOf("A.md"), offset: text.indexOf("[^a]:") },
    ]);
    await fixture.root.dispose();
  },
);
