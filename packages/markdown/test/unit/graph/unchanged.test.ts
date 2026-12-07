import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { protocol } from "../../../src/plugins/graph/protocol";
import type { GraphSnapshot } from "../../../src/plugins/graph/snapshot";
import { VIEW, graphFixture, tick } from "./fixture";

const NOTES = { "A.md": "[[B]]\n", "B.md": "# B\n", "C.md": "#tag\n" };
const ROOT = "memory:///vault";

/** Longer than the graph's debounce, so a scheduled drawing has happened or been skipped. */
const wait = async () => {
  await new Promise((resolve) => setTimeout(resolve, 400));
  for (let i = 0; i < 10; i++) {
    await tick();
  }
};

const withoutGeneration = (snapshot: GraphSnapshot) => ({
  ...snapshot,
  generation: 0,
});

async function opened() {
  const fixture = await graphFixture(NOTES);
  const panel = await fixture.open();
  await panel.page.call(protocol, "ready", VIEW);
  await wait();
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
  await panel.page.call(protocol, "view", VIEW);
  await wait();
  assert.equal(panel.snapshots.length, drawn + 1);
  assert.deepEqual(
    withoutGeneration(panel.snapshots.at(-1)!),
    withoutGeneration(before),
  );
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
    await wait();
    assert.equal(panel.snapshots.length, drawn + 1, `${name} drew once`);
    const scheduled = panel.snapshots.at(-1)!;
    await panel.page.call(protocol, "view", VIEW);
    await wait();
    assert.deepEqual(
      withoutGeneration(scheduled),
      withoutGeneration(panel.snapshots.at(-1)!),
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
  await panel.page.call(protocol, "ready", VIEW);
  await wait();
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
  await wait();
  assert.equal(panel.snapshots.length, drawn + 1);
});
