import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRoot } from "@workshop/core";
import { projectsHost } from "../../../src/plugins/projects/host";
import { OPEN_COMMAND, VIEW_ID } from "../../../src/plugins/projects/manifest";
import { provideHostServices } from "../../../src/shared/host";
import { fakeViews, memoryVaults, render, ROOT, uriOf } from "../views/fakes";
import type { Vaults } from "../../../src/plugins/vault/api";

const MAP = "resources/moc.md";
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function start(
  t: TestContext,
  vaults: Vaults,
  fake: ReturnType<typeof fakeViews>,
) {
  const root = createRoot();
  t.after(() => root.dispose());
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(projectsHost);
  await root.settled();
  await tick();
  return root;
}

test("the resource map and core files open with one click and unrelated paths are refused", async (t) => {
  const fake = fakeViews();
  fake.host.workspace.folders = () => [ROOT];
  const { vaults, index, opened } = memoryVaults({
    [MAP]: "",
    "projects/Sky/overview.md": "",
    "projects/Sky/moc.md": "",
    "projects/Sky/notes/RPC.md": "",
    "archives/Sky/moc.md": "",
  });
  const root = await start(t, vaults, fake);
  const view = fake.trees.get(VIEW_ID)!;
  const open = fake.commands.get(OPEN_COMMAND)!;
  assert.deepEqual(await render(view.source), [
    "Resources",
    ["Sky", ["Overview", "Map"]],
    ["Archives", [["Sky", ["Map"]]]],
  ]);
  const [map, project, archives] = await view.source.roots();
  assert.equal(archives?.expanded, false);
  assert.equal(project?.expanded, false);
  const overview = (await view.source.children(project!))[0]!;
  for (const row of [map!, overview]) {
    assert.equal(row.command?.id, OPEN_COMMAND);
    await open(...row.command!.args!);
  }
  await open(uriOf("projects/Sky/notes/RPC.md"));
  index.replaceFiles([]);
  await open(map!.id);
  assert.deepEqual(opened, [
    { uri: uriOf(MAP) },
    { uri: uriOf("projects/Sky/overview.md") },
  ]);
  root.emit("vault/resolved", ROOT);
  assert.equal(view.disposed, true);
  index.addFiles([{ path: MAP, uri: uriOf(MAP), mtime: 1, size: 0 }]);
  root.emit("vault/resolved", ROOT);
  assert.deepEqual(await render(fake.trees.get(VIEW_ID)!.source), [
    "Resources",
  ]);
});

test("workspace roots are independent, even for projects with the same name", async (t) => {
  const fake = fakeViews();
  const other = "memory:///Second%20Vault";
  let folders = [ROOT, other];
  let changed = () => {};
  fake.host.workspace.folders = () => folders;
  fake.host.workspace.onDidChangeFolders = (listener) => {
    changed = listener;
    return () => {};
  };
  const path = "projects/Sky/overview.md";
  const first = memoryVaults({ [path]: "" });
  const second = memoryVaults({ [path]: "" }, other);
  const vaults = {
    ...first.vaults,
    all: () => [...first.vaults.all(), ...second.vaults.all()],
  };
  await start(t, vaults, fake);
  const source = fake.trees.get(VIEW_ID)!.source;
  const roots = await source.roots();
  assert.deepEqual(
    roots.map((item) => item.label),
    ["vault", "Second Vault"],
  );
  const project = (await source.children(roots[1]!))[0]!;
  const note = (await source.children(project))[0]!;
  await fake.commands.get(OPEN_COMMAND)!(note.id);
  assert.deepEqual(first.opened, [{ uri: other + "/" + path }]);
  folders = [ROOT];
  changed();
  assert.deepEqual(await render(source), [["Sky", ["Overview"]]]);
  await fake.commands.get(OPEN_COMMAND)!(note.id);
  assert.equal(first.opened.length, 1);
});

test("an unrelated workspace stays unindexed until a resource map appears", async (t) => {
  const fake = fakeViews();
  const { vaults } = memoryVaults({ [MAP]: "" });
  const indexed = vaults.all();
  let listed = false;
  let marked = false;
  let found = () => {};
  fake.host.workspace.folders = () => [ROOT];
  fake.host.workspace.stat = async (uri) => {
    if (!marked || uri !== uriOf(MAP)) {
      throw new Error("missing");
    }
    return { mtime: 1, symbolicLink: false };
  };
  fake.host.workspace.watch = (uri, listener) => {
    assert.equal(uri, uriOf(MAP));
    found = listener;
    return () => {};
  };
  vaults.all = () => (listed ? indexed : []);
  vaults.forDocument = async (uri) => {
    assert.equal(uri, ROOT + "/");
    listed = true;
    return indexed[0]!;
  };
  await start(t, vaults, fake);
  assert.equal(listed, false);
  assert.equal(fake.trees.has(VIEW_ID), false);
  marked = true;
  found();
  await tick();
  assert.equal(listed, true);
  assert.deepEqual(await render(fake.trees.get(VIEW_ID)!.source), [
    "Resources",
  ]);
});

test("changing exclusions updates the tree and can bring back its last row without a file event", async (t) => {
  const fake = fakeViews();
  fake.host.workspace.folders = () => [ROOT];
  const { vaults, index } = memoryVaults({
    [MAP]: "",
    "projects/Sky/overview.md": "",
  });
  const files = index.files();
  const exclude = (...paths: string[]) => {
    index.replaceFiles(
      files.map((file) => ({ ...file, excluded: paths.includes(file.path) })),
    );
    index.notifyResolved();
  };
  await start(t, vaults, fake);
  const view = fake.trees.get(VIEW_ID)!;
  exclude(MAP);
  assert.deepEqual(await render(view.source), [["Sky", ["Overview"]]]);
  exclude(MAP, "projects/Sky/overview.md");
  assert.equal(view.disposed, true);
  exclude("projects/Sky/overview.md");
  const restored = fake.trees.get(VIEW_ID)!;
  assert.equal(restored.disposed, false);
  assert.deepEqual(await render(restored.source), ["Resources"]);
});

function trackedVault() {
  const { vaults, index } = memoryVaults({});
  const subscribe = index.onDidResolve.bind(index);
  const counts = { active: 0, total: 0 };
  index.onDidResolve = (listener) => {
    const stop = subscribe(listener);
    counts.active++;
    counts.total++;
    return () => {
      counts.active--;
      return stop();
    };
  };
  return { vaults, index, counts };
}

test("an empty index is observed once and released on replacement, folder removal and shutdown", async (t) => {
  const fake = fakeViews();
  let folders = [ROOT];
  let changed = () => {};
  fake.host.workspace.folders = () => folders;
  fake.host.workspace.onDidChangeFolders = (listener) => {
    changed = listener;
    return () => {};
  };
  const first = trackedVault();
  const next = trackedVault();
  let current = first;
  const vaults = { ...first.vaults, all: () => current.vaults.all() };
  const root = await start(t, vaults, fake);
  assert.equal(fake.trees.has(VIEW_ID), false);
  first.index.addFiles([{ path: MAP, uri: uriOf(MAP), mtime: 1, size: 0 }]);
  first.index.notifyResolved();
  assert.deepEqual(await render(fake.trees.get(VIEW_ID)!.source), [
    "Resources",
  ]);
  root.emit("vault/resolved", ROOT);
  assert.deepEqual(first.counts, { active: 1, total: 1 });

  current = next;
  root.emit("vault/resolved", ROOT);
  assert.equal(first.counts.active, 0);
  assert.equal(next.counts.active, 1);
  folders = [];
  changed();
  assert.equal(next.counts.active, 0);
  folders = [ROOT];
  changed();
  assert.equal(next.counts.active, 1);
  await root.dispose();
  assert.equal(next.counts.active, 0);
});
