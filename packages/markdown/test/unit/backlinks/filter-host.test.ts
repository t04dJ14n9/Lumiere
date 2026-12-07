import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { backlinksHost } from "../../../src/plugins/backlinks/host";
import backlinks from "../../../src/plugins/backlinks/manifest";
import {
  CLEAR_FILTER,
  FILTERED_CONTEXT,
  SHOW_FILTER,
  VIEW_ID,
} from "../../../src/plugins/backlinks/tree";
import { FILTER_DELAY_MS } from "../../../src/plugins/backlinks/filter-input";
import { workbenchFeatures } from "../../../src/host/workbench-features";
import { provideHostServices } from "../../../src/shared/host";
import type { Dialogs } from "../../../src/shared/host";
import { serveSearch } from "../../../src/workers/search-worker";
import type { WorkerLauncher } from "../../../src/shared/workers";
import {
  fakeViews,
  hostWith,
  memoryVaults,
  render,
  uriOf,
  wait,
} from "../views/fakes";

const notes = {
  "Target.md": "# Target",
  "A.md": "First [[Target]] alpha\nSecond [[Target]] beta",
  "B.md": "Only [[Target]] gamma",
};

/** The search worker, run in this process; records the queries it starts with. */
function inProcessWorkers(queries: string[]): WorkerLauncher {
  return {
    start(_name, options) {
      queries.push((options?.data as { query: string }).query);
      const toHost = new Set<(message: unknown) => void>();
      let toWorker: ((message: unknown) => void) | undefined;
      serveSearch({
        data: options?.data,
        post: (message) =>
          queueMicrotask(() => toHost.forEach((listener) => listener(message))),
        onMessage: (listener) => (toWorker = listener),
        close() {},
      });
      return {
        post: (message) => queueMicrotask(() => toWorker?.(message)),
        onMessage: (listener) => void toHost.add(listener),
        onError() {},
        onExit() {},
        unref() {},
        terminate: async () => {},
      };
    },
  };
}

type InputOptions = Parameters<Dialogs["input"]>[0];

async function filteredView() {
  const { vaults } = memoryVaults(notes);
  const fake = fakeViews({ "plugins.backlinks.enabled": true });
  const queries: string[] = [];
  const contexts: [string, unknown][] = [];
  const ran: string[] = [];
  const host = hostWith(fake);
  host.extensions = {
    ...host.extensions,
    workers: inProcessWorkers(queries),
  };
  host.hostCommands.execute = async (id, key, value) => {
    ran.push(id);
    if (id === "setContext") {
      contexts.push([key as string, value]);
    }
    return undefined;
  };
  let box: { options: InputOptions; close(value?: string): void } | undefined;
  host.dialogs.input = (options) =>
    new Promise((resolve) => {
      box = { options, close: resolve };
    });
  const root = createRoot();
  root.provide("vaults", vaults);
  provideHostServices(root, host);
  workbenchFeatures(root, host.settings, [
    { manifest: backlinks, plugin: backlinksHost },
  ]);
  await root.settled();
  await wait();
  fake.setActive(uriOf("Target.md"));
  await wait(400);
  const open = () => {
    const done = fake.commands.get(SHOW_FILTER)!();
    return { done, box: box! };
  };
  const filtered = () =>
    contexts.filter(([key]) => key === FILTERED_CONTEXT).at(-1)?.[1];
  return {
    fake,
    root,
    queries,
    ran,
    filtered,
    open,
    view: fake.trees.get(VIEW_ID)!,
    status: fake.statuses.get("lumiere.markdown.backlinks")!,
  };
}

const linkedRows = async (view: { source: Parameters<typeof render>[0] }) =>
  (await render(view.source, 1))[0];

test("no search worker starts until a filter is typed", async () => {
  const { root, queries } = await filteredView();
  assert.deepEqual(queries, []);
  await root.dispose();
});

test("typing filters the view once typing pauses; Enter keeps the filter", async () => {
  const { root, queries, open, view, status, filtered } = await filteredView();
  const { done, box } = open();
  assert.equal(box.options.keepOpen, true, "a click in the tree keeps it");
  box.options.onChange!("al");
  box.options.onChange!("alp");
  box.options.onChange!("beta");
  await wait(FILTER_DELAY_MS + 50);
  assert.deepEqual(queries, ["beta"], "only the query typing paused on");
  assert.equal(view.message, "Filter: beta");
  assert.equal(filtered(), true);
  assert.deepEqual(await linkedRows(view), ["Linked mentions (2)", ["A (1)"]]);
  assert.equal(status.text, "2 backlinks", "the count is not filtered");
  box.close("beta");
  await done;
  assert.equal(view.message, "Filter: beta");
  assert.deepEqual(queries, ["beta"]);
  await root.dispose();
});

test("Escape clears the filter, and the box opens with the query", async () => {
  const { root, open, view, filtered } = await filteredView();
  const first = open();
  first.box.close("gamma");
  await first.done;
  assert.deepEqual(await linkedRows(view), ["Linked mentions (2)", ["B (1)"]]);
  const second = open();
  assert.equal(second.box.options.value, "gamma");
  second.box.close(undefined);
  await second.done;
  assert.equal(view.message, undefined);
  assert.equal(filtered(), false);
  assert.deepEqual(await linkedRows(view), [
    "Linked mentions (2)",
    ["A (2)", "B (1)"],
  ]);
  await root.dispose();
});

test("Clear Filter clears it, and the filter outlives a change of note", async () => {
  const { root, fake, open, view, filtered } = await filteredView();
  const { done, box } = open();
  box.close("alpha");
  await done;
  fake.setActive(uriOf("A.md"));
  await wait(400);
  fake.setActive(uriOf("Target.md"));
  await wait(400);
  assert.equal(view.message, "Filter: alpha");
  assert.deepEqual(await linkedRows(view), ["Linked mentions (2)", ["A (1)"]]);
  await fake.commands.get(CLEAR_FILTER)!();
  assert.equal(view.message, undefined);
  assert.equal(filtered(), false);
  await root.dispose();
});

test("a query that does not parse keeps the last filter and says why", async () => {
  const { root, open, view } = await filteredView();
  const { done, box } = open();
  box.options.onChange!("gamma");
  await wait(FILTER_DELAY_MS + 50);
  box.options.onChange!("gamma OR");
  await wait(FILTER_DELAY_MS + 50);
  assert.match(view.message ?? "", /^Filter: gamma OR \(.+\)$/);
  assert.deepEqual(await linkedRows(view), ["Linked mentions (2)", ["B (1)"]]);
  box.close("gamma");
  await done;
  assert.equal(view.message, "Filter: gamma");
  await root.dispose();
});

test("an invalid first query still offers Clear Filter, which clears it", async () => {
  const { root, fake, open, view, filtered } = await filteredView();
  const { done, box } = open();
  box.close("gamma OR");
  await done;
  assert.match(view.message ?? "", /^Filter: gamma OR \(.+\)$/);
  assert.equal(filtered(), true);
  await fake.commands.get(CLEAR_FILTER)!();
  assert.equal(view.message, undefined);
  assert.equal(filtered(), false);
  await root.dispose();
});

test("Clear Filter closes an open box, so Enter cannot bring the query back", async () => {
  const { root, fake, ran, open, view } = await filteredView();
  const { done, box } = open();
  box.options.onChange!("alpha");
  await wait(FILTER_DELAY_MS + 50);
  await fake.commands.get(CLEAR_FILTER)!();
  assert.ok(ran.includes("workbench.action.closeQuickOpen"));
  box.close(undefined);
  await done;
  assert.equal(view.message, undefined);
  await root.dispose();
});

test("stopping the plugin clears the Clear Filter context key", async () => {
  const { root, open, filtered } = await filteredView();
  const { done, box } = open();
  box.close("alpha");
  await done;
  assert.equal(filtered(), true);
  await root.dispose();
  await wait();
  assert.equal(filtered(), undefined);
});
