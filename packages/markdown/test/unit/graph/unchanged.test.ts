import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { protocol } from "../../../src/plugins/graph/protocol";
import { VIEW, graphFixture, nextDrawing, tick, until } from "./fixture";

const NOTES = { "A.md": "[[B]]\n", "B.md": "# B\n", "C.md": "#tag\n" };
const ROOT = "memory:///vault";

/** Longer than the graph's debounce, so a drawing that was not to be has had its chance. */
const wait = async () => {
  await new Promise((resolve) => setTimeout(resolve, 400));
  for (let i = 0; i < 10; i++) {
    await tick();
  }
};

const withoutGeneration = <Snapshot extends object>(snapshot: Snapshot) => ({
  ...snapshot,
  generation: 0,
});

async function opened() {
  const fixture = await graphFixture(NOTES);
  const panel = await fixture.open();
  await nextDrawing(panel, () => panel.page.call(protocol, "ready", VIEW));
  const { index } = fixture.memory;
  /** What the vault plugin does after a typing pause in a note. */
  const typed = (path: string, text: string) => {
    index.setMetadata(path, metadata(text));
    fixture.root.emit("vault/changed", ROOT, { type: "modify", path });
    fixture.root.emit("vault/resolved", ROOT);
  };
  return { fixture, panel, typed };
}

test("a typing pause that moves no file, link or property does not draw the graph again", async (t) => {
  const { fixture, panel, typed } = await opened();
  t.after(() => fixture.root.dispose());
  const drawn = panel.snapshots.length;
  assert.ok(drawn > 0);

  typed("A.md", "words before [[B]]\nand after\n");
  typed("C.md", "#tag and more words\n");
  await wait();
  assert.equal(panel.snapshots.length, drawn, "nothing was sent");

  // Drawing it again by hand gives what is on screen.
  const before = panel.snapshots.at(-1)!;
  const again = await nextDrawing(panel, () =>
    panel.page.call(protocol, "view", VIEW),
  );
  assert.equal(panel.snapshots.length, drawn + 1);
  assert.deepEqual(withoutGeneration(again), withoutGeneration(before));
});

test("a link, a property or a new file draws the graph again, and the drawing is the full one", async (t) => {
  const { fixture, panel, typed } = await opened();
  t.after(() => fixture.root.dispose());
  const edits: [string, () => void][] = [
    ["a new link", () => typed("A.md", "[[B]] [[C]]\n")],
    ["a missing link", () => typed("A.md", "[[B]] [[C]] [[Nowhere]]\n")],
    ["a title", () => typed("B.md", "---\ntitle: Bee\n---\n# B\n")],
    [
      "a new file",
      () => {
        const { index } = fixture.memory;
        index.upsertFile({
          uri: `${ROOT}/D.md`,
          path: "D.md",
          mtime: 1,
          size: 1,
        });
        index.setMetadata("D.md", metadata("[[A]]\n"));
        fixture.root.emit("vault/changed", ROOT, {
          type: "create",
          path: "D.md",
        });
        fixture.root.emit("vault/resolved", ROOT);
      },
    ],
  ];
  for (const [name, edit] of edits) {
    const drawn = panel.snapshots.length;
    edit();
    await until(() => panel.snapshots.length > drawn);
    await wait();
    assert.equal(panel.snapshots.length, drawn + 1, `${name} drew once`);
    const scheduled = panel.snapshots.at(-1)!;
    const full = await nextDrawing(panel, () =>
      panel.page.call(protocol, "view", VIEW),
    );
    assert.deepEqual(
      withoutGeneration(scheduled),
      withoutGeneration(full),
      `${name}: the scheduled drawing equals a full one`,
    );
  }
});

test("a changed setting draws the graph again even when the vault did not change", async (t) => {
  const settingsChanged = new Set<() => void>();
  const fixture = await graphFixture(NOTES, undefined, (host) => {
    host.settings.onChange = (listener) => {
      settingsChanged.add(listener);
      return () => {
        settingsChanged.delete(listener);
      };
    };
  });
  t.after(() => fixture.root.dispose());
  const panel = await fixture.open();
  await nextDrawing(panel, () => panel.page.call(protocol, "ready", VIEW));
  const drawn = panel.snapshots.length;
  assert.ok(settingsChanged.size > 0, "the plugin listens to settings");

  fixture.root.emit("vault/resolved", ROOT);
  await wait();
  assert.equal(
    panel.snapshots.length,
    drawn,
    "a vault event alone draws nothing",
  );

  for (const listener of settingsChanged) {
    listener();
  }
  await until(() => panel.snapshots.length > drawn);
  assert.equal(panel.snapshots.length, drawn + 1);
});

test("a file whose time changes can change where a link goes when two names differ only in case", async (t) => {
  // `[[BEE]]` matches neither file exactly, so it goes to the file the index
  // took last; saving the other one makes that one the last.
  const fixture = await graphFixture({
    "A.md": "[[BEE]]\n",
    "Bee.md": "# Bee\n",
    "bee.md": "# bee\n",
  });
  t.after(() => fixture.root.dispose());
  const panel = await fixture.open();
  await nextDrawing(panel, () => panel.page.call(protocol, "ready", VIEW));
  const targetOfA = () =>
    panel.snapshots
      .at(-1)!
      .edges.filter((edge) => edge.source === "A.md")
      .map((edge) => edge.target);
  const first = targetOfA();
  assert.equal(first.length, 1);
  const { index } = fixture.memory;
  const other = first[0] === "bee.md" ? "Bee.md" : "bee.md";
  const file = index.file(other)!;
  index.upsertFile({ ...file, mtime: file.mtime + 1 });
  fixture.root.emit("vault/changed", ROOT, { type: "modify", path: other });
  fixture.root.emit("vault/resolved", ROOT);
  await until(() => targetOfA()[0] === other);
  assert.deepEqual(targetOfA(), [other], "the edge follows the link");
  // What is on screen is what a full drawing shows.
  const shown = panel.snapshots.at(-1)!;
  const full = await nextDrawing(panel, () =>
    panel.page.call(protocol, "view", VIEW),
  );
  assert.deepEqual(withoutGeneration(shown), withoutGeneration(full));
});
