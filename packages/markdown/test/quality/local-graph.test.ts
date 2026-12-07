/**
 * What the Local Graph pane costs on the real Markdown host, in a vault of
 * 3,000 files with 1,000 linked notes: activation with the pane collapsed and
 * restored expanded, its first drawing, a prose edit while it is visible and
 * any work while it is hidden. Timings are recorded, not budgeted; the work
 * counts are asserted.
 */
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { bootstrap } from "../../src/host/bootstrap";
import { localProtocol } from "../../src/plugins/graph/local-protocol";
import type { LocalSnapshot } from "../../src/plugins/graph/local-snapshot";
import { LOCAL_GRAPH_VIEW } from "../../src/plugins/graph/local-session";
import { MemoryVaultIndex } from "../../src/plugins/vault/memory-index";
import { Endpoint } from "../../src/shared/rpc/endpoint";
import { fakeHost } from "../support/vscode-fake";
import { fakeViews } from "../unit/views/fakes";
import { MemoryFileSystem, memorySystem, wait } from "../unit/vault/memory-fs";
import { record } from "./budgets";
import { vaultFiles } from "./large-vault";

const ROOT = "memory:///vault";
const NOTE = `${ROOT}/notes/Note 0.md`;
const RUNS = 5;

/** Index reads by anyone, counted: `files` is a full-vault scan, the rest one note's links each. */
const reads = { files: 0, resolvedLinks: 0, backlinks: 0 };
for (const name of Object.keys(reads) as (keyof typeof reads)[]) {
  const original = MemoryVaultIndex.prototype[name] as (
    ...args: unknown[]
  ) => unknown;
  (MemoryVaultIndex.prototype as unknown as Record<string, unknown>)[name] =
    function (this: unknown, ...args: unknown[]) {
      reads[name] += 1;
      return original.apply(this, args);
    };
}
const counted = () => ({ ...reads });

async function startHost() {
  const fs = new MemoryFileSystem({
    ".obsidian/app.json": "{}",
    ...vaultFiles(3_000, 1_000),
  });
  const system = memorySystem(fs, [`${ROOT}/.obsidian`]);
  const views = fakeViews();
  views.setActive(NOTE);
  const host = fakeHost({
    settings: { forNote: () => ({ preset: "obsidian", mode: "livePreview" }) },
  });
  host.views = views.views;
  host.activeEditor = views.host.activeEditor;
  host.storage = { get: (_key, fallback) => fallback, update: async () => {} };
  const started = performance.now();
  const root = await bootstrap(host, system.value);
  const activationMs = performance.now() - started;
  return { root, views, system, started, activationMs };
}

/** VS Code shows the pane and its page says `ready`. */
function showPane(views: ReturnType<typeof fakeViews>) {
  const shown = views.resolveWebviewView(LOCAL_GRAPH_VIEW);
  const toPage = new Set<(message: unknown) => void>();
  shown.bare.webview.post = (message) =>
    queueMicrotask(() => toPage.forEach((listen) => listen(message)));
  const page = new Endpoint(
    {
      send: (message) => queueMicrotask(() => shown.send(message)),
      listen: (receive) => {
        toPage.add(receive);
        return () => {
          toPage.delete(receive);
        };
      },
    },
    {
      after(ms, callback) {
        const timer = setTimeout(callback, ms);
        return () => clearTimeout(timer);
      },
    },
    undefined,
    { session: `page-${Math.random()}` },
  );
  const snapshots: LocalSnapshot[] = [];
  let drawn = () => {};
  const ready = new Promise<void>((resolve) => {
    drawn = resolve;
  });
  page.on(localProtocol, "snapshot", (snapshot) => {
    snapshots.push(snapshot as LocalSnapshot);
    if (snapshot.completeness === "ready" && snapshot.nodes.length > 0) {
      drawn();
    }
  });
  void page.call(localProtocol, "ready", {});
  return { shown, snapshots, ready };
}

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** Until every queued parse has drained and the pane's debounce has run. */
async function drain(root: Awaited<ReturnType<typeof bootstrap>>) {
  await (await root.service("vaults")!.forDocument(NOTE)).settled();
  await wait(400);
}

test("the Local Graph pane: activation, first drawing, and no vault work while typing or hidden", async () => {
  const cold: number[] = [];
  const restored: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const collapsed = await startHost();
    cold.push(collapsed.activationMs);
    await collapsed.root.dispose();

    const expanded = await startHost();
    const pane = showPane(expanded.views);
    await pane.ready;
    restored.push(performance.now() - expanded.started);
    await expanded.root.dispose();
  }

  const { root, views, system } = await startHost();
  try {
    await drain(root);
    const before = counted();
    const firstStarted = performance.now();
    const pane = showPane(views);
    await pane.ready;
    const firstDrawingMs = performance.now() - firstStarted;
    const firstReads = diff(before, counted());
    await drain(root);

    const drawn = pane.snapshots.length;
    const typingBefore = counted();
    for (let edit = 0; edit < 5; edit++) {
      system.type(
        NOTE,
        `---\ntags: [topic0]\n---\n# Note 0\n\nSee [[Note 1]] and [[Note 7]]. #t0\n\nProse ${edit}.\n`,
      );
      await drain(root);
    }
    const typingReads = diff(typingBefore, counted());
    assert.equal(pane.snapshots.length, drawn, "prose sent no drawing");
    assert.deepEqual(typingReads, { files: 0, resolvedLinks: 0, backlinks: 0 });

    // The same path with a new link does draw: the prose edits above ran.
    const linkBefore = counted();
    system.type(
      NOTE,
      "# Note 0\n\nSee [[Note 1]], [[Note 7]] and [[Note 3]].\n",
    );
    await drain(root);
    const linkReads = diff(linkBefore, counted());
    assert.ok(pane.snapshots.length > drawn, "a new link drew again");
    assert.equal(linkReads.files, 0);

    pane.shown.hide();
    const hiddenBefore = counted();
    views.setActive(`${ROOT}/notes/Note 5.md`);
    system.type(NOTE, "# Note 0\n\nNow [[Note 9]].\n");
    await drain(root);
    const hiddenReads = diff(hiddenBefore, counted());
    assert.deepEqual(hiddenReads, { files: 0, resolvedLinks: 0, backlinks: 0 });

    record("local-graph", {
      activationCollapsedMs: median(cold),
      restoredExpandedFirstDrawingMs: median(restored),
      firstDrawingMs,
      firstReads,
      typingReads,
      linkReads,
      hiddenReads,
    });
  } finally {
    await root.dispose();
  }
});

function diff(
  before: typeof reads,
  after: typeof reads,
): Record<keyof typeof reads, number> {
  return {
    files: after.files - before.files,
    resolvedLinks: after.resolvedLinks - before.resolvedLinks,
    backlinks: after.backlinks - before.backlinks,
  };
}
