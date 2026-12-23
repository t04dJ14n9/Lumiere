import test from "node:test";
import assert from "node:assert/strict";
import { protocol } from "../../../src/plugins/graph/protocol";
import { VIEW, graphFixture, tick } from "./fixture";

const NOTES = { "A.md": "[[B]]\n", "B.md": "# B\n" };

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await tick();
  }
}

test("closing the graph panel releases what the host listened to on it", async (t) => {
  const fixture = await graphFixture(NOTES);
  t.after(() => fixture.root.dispose());
  for (let round = 0; round < 3; round++) {
    const opened = await fixture.open();
    await settle();
    assert.ok(opened.listeners() > 0, "an open panel is listened to");
    opened.panel.dispose();
    await settle();
    assert.equal(
      opened.listeners(),
      0,
      `round ${round}: a closed panel keeps no listeners until the plugin stops`,
    );
  }
});

test("a click on the drawn graph opens its note while a refresh waits for the vault", async (t) => {
  const fixture = await graphFixture(NOTES);
  t.after(() => fixture.root.dispose());
  const opened = await fixture.open();
  await opened.page.call(protocol, "ready", VIEW);
  await settle();
  const drawn = opened.snapshots.at(-1)!;
  assert.ok(drawn.nodes.length > 0);
  // The vault is busy: the refresh the view change asks for is not sent yet.
  let finishIndexing = () => {};
  const vault = fixture.memory.vaults.all()[0]!;
  const indexing = new Promise<void>((resolve) => {
    finishIndexing = resolve;
  });
  vault.settled = () => indexing;
  t.after(() => finishIndexing());
  await opened.page.call(protocol, "view", { ...VIEW, depth: 3 });
  await settle();
  assert.equal(opened.snapshots.at(-1), drawn);

  const result = await opened.page.call(protocol, "open", {
    scopeId: drawn.scopeId,
    nodeId: drawn.nodes[0]!.id,
    generation: drawn.generation,
  });
  assert.deepEqual(result, { opened: true });
  assert.equal(fixture.memory.opened.length, 1);

  finishIndexing();
  await settle();
  const refreshed = opened.snapshots.at(-1)!;
  assert.ok(refreshed.generation > drawn.generation);
  assert.deepEqual(
    await opened.page.call(protocol, "open", {
      scopeId: drawn.scopeId,
      nodeId: drawn.nodes[0]!.id,
      generation: drawn.generation,
    }),
    { opened: false },
    "once the new drawing is sent, the old one's clicks are refused",
  );
});

test("a vault change with no graph panel open starts no timer", async (t) => {
  const fixture = await graphFixture(NOTES);
  t.after(() => fixture.root.dispose());
  const original = globalThis.setTimeout;
  let timers = 0;
  globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
    timers += 1;
    return original(...args);
  }) as typeof setTimeout;
  try {
    fixture.root.emit("vault/changed", "memory:///vault", {
      type: "modify",
      path: "A.md",
    });
    fixture.root.emit("vault/resolved", "memory:///vault");
  } finally {
    globalThis.setTimeout = original;
  }
  assert.equal(timers, 0);
});

test("the first panel opens with the settings as they are then, not at startup", async (t) => {
  const values: Record<string, unknown> = {
    "graph.defaultMode": "local",
    "graph.localDepth": 2,
  };
  const fixture = await graphFixture(NOTES, undefined, (host) => {
    const get = host.settings.get;
    host.settings.get = ((key: string, fallback: unknown) =>
      key in values ? values[key] : get(key, fallback)) as typeof get;
  });
  t.after(() => fixture.root.dispose());
  values["graph.localDepth"] = 4;
  const opened = await fixture.open();
  await opened.page.call(protocol, "ready", { ...VIEW, saved: false });
  await settle();
  assert.equal(opened.snapshots.at(-1)?.depth, 4);
});

test("reopening a closed graph takes the note now in front, in Local mode too", async (t) => {
  let front = "A.md";
  const fixture = await graphFixture(
    { ...NOTES, "C.md": "alone\n" },
    undefined,
    (host) => {
      host.activeEditor.note = () => `memory:///vault/${front}`;
    },
  );
  t.after(() => fixture.root.dispose());
  const local = { ...VIEW, mode: "local" as const, saved: true };
  const first = await fixture.open();
  await first.page.call(protocol, "ready", local);
  await settle();
  const drawn = first.snapshots.at(-1)!;
  // A clicked node becomes the focus while the panel lasts.
  await first.page.call(protocol, "open", {
    scopeId: drawn.scopeId,
    nodeId: "B.md",
    generation: drawn.generation,
  });
  await settle();
  first.panel.dispose();
  await settle();

  front = "C.md";
  const second = await fixture.open();
  await second.page.call(protocol, "ready", local);
  await settle();
  assert.deepEqual(
    second.snapshots.at(-1)!.nodes.map((node) => node.id),
    ["C.md"],
  );
});

test("a save while the panel is hidden draws nothing", async (t) => {
  const fixture = await graphFixture(NOTES);
  t.after(() => fixture.root.dispose());
  const opened = await fixture.open();
  await opened.page.call(protocol, "ready", VIEW);
  await settle();
  const drawn = opened.snapshots.length;
  Object.assign(opened.panel, { visible: false });
  const { index } = fixture.memory;
  index.upsertFile({ ...index.file("A.md")!, mtime: 2 });
  fixture.root.emit("vault/changed", "memory:///vault", {
    type: "modify",
    path: "A.md",
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  await settle();
  assert.equal(opened.snapshots.length, drawn);
});

test("a vault picker that is up or dismissed does not claim that no folder is open", async (t) => {
  const fixture = await graphFixture(NOTES, undefined, (host) => {
    host.dialogs.pick = async () => undefined;
  });
  t.after(() => fixture.root.dispose());
  const opened = await fixture.choose();
  await opened.page.call(protocol, "ready", VIEW);
  await settle();
  assert.equal(opened.snapshots.at(-1)?.reason, "Choose a vault to graph");
});

test("a reopened graph does not apply the closed panel's filters", async (t) => {
  const fixture = await graphFixture(NOTES);
  t.after(() => fixture.root.dispose());
  const first = await fixture.open();
  await first.page.call(protocol, "ready", VIEW);
  await first.page.call(protocol, "view", {
    ...VIEW,
    filters: { ...VIEW.filters, text: "no such note" },
  });
  await settle();
  assert.equal(first.snapshots.at(-1)!.nodes.length, 0);
  first.panel.dispose();
  await settle();

  const second = await fixture.open();
  await second.page.call(protocol, "ready", VIEW);
  await settle();
  assert.equal(second.snapshots.at(-1)!.nodes.length, 2);
});

test("a vault picked after its panel was closed is not held for the next one", async (t) => {
  let front = "A.md";
  let pick = () => {};
  const fixture = await graphFixture(NOTES, undefined, (host) => {
    host.activeEditor.note = () => `memory:///vault/${front}`;
    host.dialogs.pick = (options) =>
      new Promise((resolve) => {
        pick = () => resolve({ item: options.items("")[0]!, query: "" });
      });
  });
  t.after(() => fixture.root.dispose());
  const first = await fixture.choose();
  await settle();
  first.panel.dispose();
  await settle();
  pick();
  await settle();

  front = "B.md";
  const second = await fixture.open();
  await second.page.call(protocol, "ready", {
    ...VIEW,
    mode: "local",
    saved: true,
  });
  await settle();
  const focus = second.snapshots.at(-1)!.nodes.find((node) => node.focus);
  assert.equal(focus?.id, "B.md");
});
