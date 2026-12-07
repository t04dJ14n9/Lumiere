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
  /** An edit as the index sees it: the unsaved text, parsed. */
  const edit = (path: string, text: string) => {
    fixture.texts.set(path, text);
    fixture.index.setMetadata(path, metadata(text));
  };
  /** The notes read for Unlinked mentions: those the active note does not link from. */
  const unlinkedReads = () => reads.filter((uri) => uri !== uriOf("A.md"));
  return { ...fixture, reads, edit, unlinkedReads };
}

/** What the view does after a typing pause: follow the note again and list everything. */
async function refresh(tree: BacklinksTree, path: string) {
  await tree.setNote(uriOf(path));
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
