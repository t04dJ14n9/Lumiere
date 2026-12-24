import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { BacklinksTree } from "../../../src/plugins/backlinks/tree";
import { memoryVaults, render, uriOf } from "../views/fakes";

const NOTES = {
  "Target.md": "---\naliases: [Big Map]\n---\nTarget body [[Other]]",
  "A.md": "Links [[Target]] here",
  "C.md": "Mentions target and the big map, no link.",
  "D.md": "Nothing here.",
  "E.md": "A target again.",
  "Other.md": "",
};

/** The vault, with the notes read through `vaults.text` recorded. */
function counted() {
  const fixture = memoryVaults(NOTES);
  const reads: string[] = [];
  const read = fixture.vaults.text.bind(fixture.vaults);
  fixture.vaults.text = async (uri) => {
    reads.push(uri);
    return read(uri);
  };
  /** An edit as the index sees it: the unsaved text, then its parse. */
  const edit = (path: string, text: string) => {
    typed(path, text);
    fixture.index.setMetadata(path, metadata(text));
  };
  /** What the indexer does the moment a document changes, before it parses it. */
  const typed = (path: string, text: string) => {
    fixture.texts.set(path, text);
    fixture.index.touch(path);
  };
  /** The notes read for Unlinked mentions: those the active note does not link from. */
  const unlinkedReads = () => reads.filter((uri) => uri !== uriOf("A.md"));
  return { ...fixture, reads, edit, typed, unlinkedReads };
}

/** What the view does after a typing pause: follow the note again and list everything. */
async function refresh(tree: BacklinksTree, path: string) {
  await tree.setTarget(uriOf(path));
  return render(tree);
}

test("a typing pause in the active note reads no other note again", async () => {
  const live = counted();
  const tree = new BacklinksTree(live.vaults);
  const first = await refresh(tree, "Target.md");
  assert.deepEqual(live.unlinkedReads().sort(), [
    uriOf("C.md"),
    uriOf("D.md"),
    uriOf("E.md"),
    uriOf("Other.md"),
  ]);
  live.reads.length = 0;
  live.edit(
    "Target.md",
    "---\naliases: [Big Map]\n---\nwords first, Target body [[Other]]",
  );
  assert.deepEqual(await refresh(tree, "Target.md"), first);
  assert.deepEqual(live.unlinkedReads(), [], "no other note was read");
});

test("a note that changed is read again, and only that one", async () => {
  const live = counted();
  const tree = new BacklinksTree(live.vaults);
  await refresh(tree, "Target.md");
  live.reads.length = 0;
  live.edit("D.md", "Now the big map is here, and a target too.");
  const after = await refresh(tree, "Target.md");
  assert.deepEqual(live.unlinkedReads(), [uriOf("D.md")]);
  assert.match(JSON.stringify(after), /Now the big map is here/);
});

test("a new name for the active note, or the context setting, looks at every note again", async () => {
  let extra = false;
  const live = counted();
  const tree = new BacklinksTree(live.vaults, undefined, () => extra);
  await refresh(tree, "Target.md");
  live.reads.length = 0;
  live.edit(
    "Target.md",
    "---\naliases: [Big Map, Nothing]\n---\nTarget body [[Other]]",
  );
  const renamed = await refresh(tree, "Target.md");
  assert.equal(live.unlinkedReads().length, 4, "one read per candidate note");
  assert.match(JSON.stringify(renamed), /Nothing here\./);
  live.reads.length = 0;
  extra = true;
  await refresh(tree, "Target.md");
  assert.equal(live.unlinkedReads().length, 4);
});

test("the lines equal those of a view that has read nothing before, through a run of edits", async () => {
  const live = counted();
  const tree = new BacklinksTree(live.vaults);
  const sameAsCold = async (path: string) => {
    const cold = new BacklinksTree(live.vaults);
    assert.deepEqual(await refresh(tree, path), await refresh(cold, path));
  };
  await sameAsCold("Target.md");
  live.edit("C.md", "target target\ntarget");
  await sameAsCold("Target.md");
  live.edit("E.md", "Gone: [[Target]]");
  await sameAsCold("Target.md");
  live.edit("E.md", "A target again, unlinked once more.");
  await sameAsCold("Target.md");
  live.index.deleteFile("D.md");
  await sameAsCold("Target.md");
  await sameAsCold("C.md");
  await sameAsCold("Target.md");
});

test("an edit that keeps a note's time and size is read when the file event arrives", async () => {
  const live = counted();
  const tree = new BacklinksTree(live.vaults);
  assert.doesNotMatch(
    JSON.stringify(await refresh(tree, "Target.md")),
    /the big map is here/,
  );
  // Another program rewrote the file with the same length inside the same
  // clock tick: the watcher reports it, and the index sees no new stats.
  live.texts.set("D.md", "the big map is here!");
  const { uri, path, mtime, size } = live.index.file("D.md")!;
  live.index.upsertFile({ uri, path, mtime, size });
  assert.match(
    JSON.stringify(await refresh(tree, "Target.md")),
    /the big map is here/,
  );
});

test("an unsaved mention that is undone before the index parses it leaves no row", async () => {
  const live = counted();
  const tree = new BacklinksTree(live.vaults);
  const rows = async () => JSON.stringify(await refresh(tree, "Target.md"));
  assert.doesNotMatch(await rows(), /typed big map/);
  // The view refreshes inside the pause before the index has parsed the edit.
  live.typed("D.md", "a typed big map");
  assert.match(await rows(), /typed big map/);
  // Undone before the parse: the index still holds the note as it was.
  live.typed("D.md", "Nothing here.");
  assert.doesNotMatch(await rows(), /typed big map/);
  assert.deepEqual(
    await refresh(tree, "Target.md"),
    await refresh(new BacklinksTree(live.vaults), "Target.md"),
  );
});

test("a typing pause reads no linking note again until it, or how its links resolve, changes", async () => {
  const live = counted();
  const tree = new BacklinksTree(live.vaults);
  const linkingReads = () => live.reads.filter((uri) => uri === uriOf("A.md"));
  await refresh(tree, "Target.md");
  live.reads.length = 0;
  live.edit(
    "Target.md",
    "---\naliases: [Big Map]\n---\nmore words, Target body [[Other]]",
  );
  await refresh(tree, "Target.md");
  assert.deepEqual(linkingReads(), []);

  live.edit("A.md", "Now links [[Target]] there");
  const changed = await refresh(tree, "Target.md");
  // Once for its links' lines, once for its bare mentions.
  assert.equal(linkingReads().length, 2);
  assert.match(JSON.stringify(changed), /there/);

  live.reads.length = 0;
  live.index.upsertFile({
    uri: uriOf("sub/Target.md"),
    path: "sub/Target.md",
    mtime: 1,
    size: 1,
  });
  await refresh(tree, "Target.md");
  assert.equal(linkingReads().length, 1);
});

test("vaults with the same paths show their own lines, not each other's", async () => {
  // Two copies of one notes folder: equal paths, revisions and counters.
  const copy = (word: string) =>
    memoryVaults(
      {
        "Target.md": "",
        "A.md": `${word} linked [[Target]]`,
        "C.md": `${word} mentions target`,
      },
      `memory:///${word}`,
    );
  const one = copy("one");
  const two = copy("two");
  const of = (uri: string) => (uri.startsWith("memory:///one/") ? one : two);
  const tree = new BacklinksTree({
    ...one.vaults,
    locate: (uri) => of(uri).vaults.locate(uri),
    text: (uri) => of(uri).vaults.text(uri),
  });
  for (const word of ["one", "two", "one"]) {
    await tree.setTarget(`memory:///${word}/Target.md`);
    const rows = JSON.stringify(await render(tree));
    assert.ok(rows.includes(`${word} linked`), rows);
    assert.ok(rows.includes(`${word} mentions`), rows);
  }
});

test("a folder indexed again, its revisions starting over, is read again", async () => {
  const folder = (word: string) =>
    memoryVaults({
      "Target.md": "",
      "A.md": `${word} linked [[Target]]`,
      "C.md": `${word} mentions target`,
    });
  let current = folder("first");
  const tree = new BacklinksTree({
    ...current.vaults,
    locate: (uri) => current.vaults.locate(uri),
    text: (uri) => current.vaults.text(uri),
  });
  await refresh(tree, "Target.md");
  current = folder("second");
  const rows = JSON.stringify(await refresh(tree, "Target.md"));
  assert.ok(rows.includes("second linked"), rows);
  assert.ok(rows.includes("second mentions"), rows);
});
