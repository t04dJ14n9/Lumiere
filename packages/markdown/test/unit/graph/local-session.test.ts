import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { defaultLocalOptions } from "../../../src/plugins/graph/local-options";
import { localProtocol } from "../../../src/plugins/graph/local-protocol";
import { LOCAL_GRAPH_VIEW } from "../../../src/plugins/graph/local-session";
import type { LocalSnapshot } from "../../../src/plugins/graph/local-snapshot";
import type { Vault, Vaults } from "../../../src/plugins/vault/api";
import { contributionId } from "../../../src/shared/setting-schema";
import { memoryVaults, ROOT, uriOf } from "../views/fakes";
import { localFixture, pause, settle } from "./local-fixture";

const NOTES = {
  "A.md": "[[B]]\n",
  "B.md": "[[C]]\n",
  "C.md": "plain\n",
  "E.md": "elsewhere\n",
  "G.md": "alone\n",
};

const ids = (snapshot: LocalSnapshot | undefined) =>
  snapshot?.nodes.map((node) => node.id).sort();

const withoutGeneration = (snapshot: LocalSnapshot | undefined) =>
  snapshot && { ...snapshot, generation: 0 };

/** The pane open on A, drawn. */
async function shownOnA(t: { after(fn: () => void): void }) {
  const fixture = await localFixture(NOTES);
  t.after(() => void fixture.root.dispose());
  fixture.fake.setActive(uriOf("A.md"));
  const pane = fixture.show();
  await fixture.ready(pane.page);
  const { index } = fixture.memory;
  /** What the vault plugin does after a typing pause in a note. */
  const typed = (path: string, text: string) => {
    index.setMetadata(path, metadata(text));
    fixture.root.emit("vault/changed", ROOT, { type: "modify", path });
    fixture.root.emit("vault/resolved", ROOT);
  };
  return { fixture, pane, typed };
}

function countTimers(run: () => void): number {
  const original = globalThis.setTimeout;
  let timers = 0;
  globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
    timers += 1;
    return original(...args);
  }) as typeof setTimeout;
  try {
    run();
  } finally {
    globalThis.setTimeout = original;
  }
  return timers;
}

test("the pane draws the active note's neighbourhood and follows the note in front", async (t) => {
  const { fixture, pane } = await shownOnA(t);
  const first = pane.page.snapshots.at(-1);
  assert.equal(first?.focusId, "A.md");
  assert.deepEqual(ids(first), ["A.md", "B.md"]);

  fixture.fake.setActive(uriOf("B.md"));
  await settle();
  assert.equal(pane.page.snapshots.at(-1)?.focusId, "B.md");
  assert.deepEqual(ids(pane.page.snapshots.at(-1)), ["A.md", "B.md", "C.md"]);

  const drawn = pane.page.snapshots.length;
  fixture.fake.setActive(uriOf("B.md"));
  await settle();
  assert.equal(pane.page.snapshots.length, drawn, "the same note again");
});

test("a hidden pane does no work for note switches or vault changes", async (t) => {
  const { fixture, pane, typed } = await shownOnA(t);
  const vaults = fixture.memory.vaults;
  let located = 0;
  const locate = vaults.locate;
  vaults.locate = (uri) => {
    located += 1;
    return locate(uri);
  };
  pane.shown.hide();
  await settle();
  const drawn = pane.page.snapshots.length;
  let read = 0;
  const note = fixture.fake.host.activeEditor.note;
  fixture.fake.host.activeEditor.note = () => {
    read += 1;
    return note();
  };
  const timers = countTimers(() => {
    fixture.fake.setActive(uriOf("B.md"));
    typed("G.md", "[[A]]\n");
  });
  await pause();
  assert.equal(timers, 0);
  assert.equal(located, 0);
  assert.equal(read, 0, "the note in front is not even read");
  assert.equal(pane.page.snapshots.length, drawn);

  await pane.reload();
  assert.equal(pane.page.snapshots.at(-1)?.focusId, "B.md");
});

test("a page loaded again gets the whole drawing though nothing changed", async (t) => {
  const { pane } = await shownOnA(t);
  const before = pane.page.snapshots.at(-1);
  await pane.reload();
  assert.equal(pane.page.snapshots.length, 1, "the new page's first drawing");
  assert.deepEqual(
    withoutGeneration(pane.page.snapshots[0]),
    withoutGeneration(before),
  );
});

test("a view closed and resolved again draws in the new one", async (t) => {
  const { fixture, pane } = await shownOnA(t);
  pane.shown.dispose();
  await settle();
  const again = fixture.show();
  await fixture.ready(again.page);
  assert.deepEqual(ids(again.page.snapshots.at(-1)), ["A.md", "B.md"]);
});

test("a typing pause that moves no link starts no timer; a link into the neighbourhood draws again", async (t) => {
  const { pane, typed } = await shownOnA(t);
  const drawn = pane.page.snapshots.length;
  const timers = countTimers(() => typed("A.md", "words [[B]] more words\n"));
  await pause();
  assert.equal(timers, 0);
  assert.equal(pane.page.snapshots.length, drawn);

  typed("G.md", "now [[A]]\n");
  await pause();
  assert.deepEqual(ids(pane.page.snapshots.at(-1)), ["A.md", "B.md", "G.md"]);
});

test("a link elsewhere redraws nothing, and the drawing on screen stays clickable", async (t) => {
  const { fixture, pane, typed } = await shownOnA(t);
  const drawn = pane.page.snapshots.at(-1)!;
  typed("E.md", "[[G]]\n");
  await pause();
  assert.equal(pane.page.snapshots.at(-1), drawn, "nothing was sent");

  const open = (nodeId: string, generation = drawn.generation) =>
    pane.page.endpoint.call(localProtocol, "open", {
      scopeId: drawn.scopeId,
      nodeId,
      generation,
    });
  await open("B.md");
  assert.deepEqual(fixture.memory.opened.at(-1), { uri: uriOf("B.md") });
  const count = fixture.memory.opened.length;
  await open("E.md");
  assert.equal(fixture.memory.opened.length, count, "not drawn");
  await open("B.md", drawn.generation - 1);
  assert.equal(fixture.memory.opened.length, count, "an older drawing");
});

test("only the last note switch draws, keyed by vault as well as path", async (t) => {
  const one = memoryVaults({ "Index.md": "[[One]]\n", "One.md": "" });
  const two = memoryVaults(
    { "Index.md": "[[Two]]\n", "Two.md": "" },
    "memory:///other",
  );
  let release = () => {};
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  const vaults: Vaults = {
    ...one.vaults,
    locate: async (uri) => {
      if (uri.startsWith("memory:///other/")) {
        return two.vaults.locate(uri);
      }
      await slow;
      return one.vaults.locate(uri);
    },
    all: (): Vault[] => [...one.vaults.all(), ...two.vaults.all()],
  };
  const fixture = await localFixture({}, { vaults });
  t.after(() => void fixture.root.dispose());
  const pane = fixture.show();
  await fixture.ready(pane.page);
  fixture.fake.setActive(uriOf("Index.md"));
  fixture.fake.setActive("memory:///other/Index.md");
  await settle();
  release();
  await settle();
  const last = pane.page.snapshots.at(-1)!;
  assert.equal(last.scopeId, "memory:///other");
  assert.deepEqual(ids(last), ["Index.md", "Two.md"]);
  assert.ok(
    pane.page.snapshots.every((snapshot) => snapshot.scopeId !== ROOT),
    "the slow first switch never drew",
  );
});

test("the pane's choices survive an empty pane, another note and a new page", async (t) => {
  const { fixture, pane } = await shownOnA(t);
  const chosen = { ...defaultLocalOptions(1), depth: 3, neighbors: true };
  await pane.page.endpoint.call(localProtocol, "options", chosen);
  await settle();
  assert.deepEqual(ids(pane.page.snapshots.at(-1)), ["A.md", "B.md", "C.md"]);

  fixture.fake.setActive(undefined);
  await settle();
  assert.match(pane.page.snapshots.at(-1)?.reason ?? "", /Open a note/);
  assert.deepEqual(pane.page.snapshots.at(-1)?.nodes, []);
  fixture.fake.setActive(uriOf("C.md"));
  await settle();
  assert.deepEqual(ids(pane.page.snapshots.at(-1)), ["A.md", "B.md", "C.md"]);

  const answered = await pane.reload();
  assert.deepEqual(answered, { options: chosen });
});

test("a new pane starts from the page's saved choices, else from the depth setting", async (t) => {
  const saved = { ...defaultLocalOptions(1), depth: 4, tags: true };
  const restored = await localFixture(NOTES);
  t.after(() => void restored.root.dispose());
  const pane = restored.show();
  assert.deepEqual(await restored.ready(pane.page, saved), { options: saved });

  const fresh = await localFixture(NOTES, {
    settings: { "graph.localDepth": 2 },
  });
  t.after(() => void fresh.root.dispose());
  const other = fresh.show();
  assert.deepEqual(await fresh.ready(other.page), {
    options: defaultLocalOptions(2),
  });
});

test("a note outside the workspace folders gets its own message", async (t) => {
  const { fixture, pane } = await shownOnA(t);
  fixture.fake.setActive("file:///elsewhere/Note.md");
  await settle();
  assert.match(pane.page.snapshots.at(-1)?.reason ?? "", /no workspace folder/);
});

test("the pane never claims the window's layout, and Open Local Graph focuses it", async (t) => {
  const { fixture } = await shownOnA(t);
  const executed: string[] = [];
  fixture.fake.host.hostCommands.execute = async (id) => {
    executed.push(id);
  };
  await fixture.fake.commands.get(contributionId("graph.openLocal"))!();
  assert.deepEqual(executed, [`${LOCAL_GRAPH_VIEW}.focus`]);
  assert.equal(fixture.layoutUsed(), 0);
});

test("an idle vault that takes a few turns to settle gets one drawing; an indexing one gets a first look", async (t) => {
  const fixture = await localFixture(NOTES);
  t.after(() => void fixture.root.dispose());
  const vault = fixture.memory.vaults.all()[0]!;
  vault.settled = async () => {
    for (let turn = 0; turn < 5; turn++) {
      await Promise.resolve();
    }
  };
  fixture.fake.setActive(uriOf("A.md"));
  const pane = fixture.show();
  await fixture.ready(pane.page);
  assert.deepEqual(
    pane.page.snapshots.map((snapshot) => snapshot.completeness),
    ["ready"],
  );

  let finish = () => {};
  vault.settled = () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    });
  fixture.fake.setActive(uriOf("B.md"));
  await pause();
  assert.equal(pane.page.snapshots.at(-1)?.completeness, "indexing");
  assert.equal(pane.page.snapshots.at(-1)?.focusId, "B.md");
  finish();
  await settle();
  assert.equal(pane.page.snapshots.at(-1)?.completeness, "ready");
});

test("a changed node cap redraws the visible pane", async (t) => {
  const listeners: (() => void)[] = [];
  const fixture = await localFixture(NOTES, {
    configureHost: (host) => {
      host.settings.onChange = (listener) => {
        listeners.push(listener as () => void);
        return () => {};
      };
    },
  });
  t.after(() => void fixture.root.dispose());
  fixture.fake.setActive(uriOf("A.md"));
  const pane = fixture.show();
  await fixture.ready(pane.page);
  fixture.fake.settings["graph.maxNodes"] = 1;
  listeners.forEach((listener) => listener());
  await settle();
  assert.match(pane.page.snapshots.at(-1)?.reason ?? "", /more than 1 notes/);
});
