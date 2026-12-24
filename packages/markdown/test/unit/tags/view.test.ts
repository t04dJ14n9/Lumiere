import { provideHostServices } from "../../../src/shared/host";
import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { metadata } from "../../../src/markdown/metadata";
import tagsManifest from "../../../src/plugins/tags/manifest";
import {
  FIND_COMMAND,
  NESTED_CONTEXT,
  SEARCH_COMMAND,
  SORT_COMMANDS,
  SORT_CONTEXTS,
  SORT_ORDERS,
  TagsTree,
  VIEW_ID,
} from "../../../src/plugins/tags/tree";
import { tagsViewHost } from "../../../src/plugins/tags/view";
import { workbenchFeatures } from "../../../src/host/workbench-features";
import {
  fakeViews,
  memoryVaults,
  render,
  uriOf,
  wait,
  hostWith,
} from "../views/fakes";

async function start(
  notes: Record<string, string>,
  settings: Record<string, unknown> = {},
  excluded: string[] = [],
  options: { viewsVisible?: boolean } = {},
  prepare: (fake: ReturnType<typeof fakeViews>) => void = () => {},
) {
  const fake = fakeViews(settings, options);
  prepare(fake);
  const { vaults, index, opened } = memoryVaults(notes);
  const lookups = { count: 0 };
  const { forWorkspace, locate } = vaults;
  vaults.forWorkspace = () => {
    lookups.count++;
    return forWorkspace();
  };
  vaults.locate = (uri) => {
    lookups.count++;
    return locate(uri);
  };
  for (const path of excluded) {
    index.upsertFile({ ...index.file(path)!, excluded: true });
  }
  const root = createRoot();
  provideHostServices(root, hostWith(fake));
  root.provide("vaults", vaults);
  root.plugin(tagsViewHost);
  await root.settled();
  await wait();
  return {
    root,
    fake,
    index,
    opened,
    lookups,
    view: fake.trees.get(VIEW_ID)!,
  };
}

test("the Tags view lists the vault's tags and a click picks a note to open", async () => {
  const { root, fake, opened, view } = await start(
    {
      "A.md": "#project/alpha and #Ideas",
      "B.md": "---\ntags: [project]\n---\nbody",
    },
    { "tags.viewNested": true },
  );
  // Most used first, as Obsidian's Tags pane sorts by default.
  assert.deepEqual(await render(view.source), [
    ["project (2)", ["alpha (1)"]],
    "Ideas (1)",
  ]);
  const [project] = await view.source.roots();
  assert.equal(project!.expanded, true, "parent tags start open");
  assert.deepEqual(project!.command, {
    id: SEARCH_COMMAND,
    args: ["memory:///vault", "project"],
  });

  const picks: string[][] = [];
  fake.dialogs.pick = async (options) => {
    const items = options.items("");
    picks.push(items.map((item) => item.label));
    const item = items[0];
    return { ...(item && { item }), query: "" };
  };
  await fake.commands.get(SEARCH_COMMAND)!("memory:///vault", "project");
  assert.deepEqual(picks, [["A.md", "B.md"]]);
  assert.deepEqual(opened, [{ uri: uriOf("A.md") }]);
  await root.dispose();
  assert.equal(view.disposed, true);
});

test("the Tags view refreshes when a file is deleted or renamed, not on a modify alone", async () => {
  const { root, index, view } = await start({ "A.md": "#a", "B.md": "#b" });
  assert.deepEqual(await render(view.source), ["a (1)", "b (1)"]);

  // The index has lost a note, and nothing is parsed after it.
  index.deleteFile("A.md");
  root.emit("vault/changed", "memory:///vault", {
    type: "modify",
    path: "B.md",
  });
  await wait(400);
  assert.deepEqual(await render(view.source), ["a (1)", "b (1)"]);
  root.emit("vault/changed", "memory:///vault", {
    type: "delete",
    path: "A.md",
  });
  await wait(400);
  assert.deepEqual(await render(view.source), ["b (1)"]);
  await root.dispose();
});

test("a collapsed Tags view reads no vault until it is shown", async () => {
  const { root, lookups, view } = await start(
    { "A.md": "#project and #Ideas" },
    {},
    [],
    { viewsVisible: false },
  );
  assert.equal(lookups.count, 0, "nothing looked up for a view nobody opened");
  assert.deepEqual(await render(view.source), []);

  view.show(true);
  await wait();
  assert.equal(lookups.count > 0, true);
  assert.deepEqual(await render(view.source), ["Ideas (1)", "project (1)"]);
  await root.dispose();
});

test("Find Tag narrows the vault's tags as the reader types, then picks a note to open", async () => {
  const { root, fake, opened } = await start(
    {
      "A.md": "#project/alpha and #Ideas",
      "B.md": "---\ntags: [project]\n---\nbody",
      "Hidden.md": "#secret",
    },
    {},
    ["Hidden.md"],
  );
  const shown: string[][] = [];
  fake.dialogs.pick = async (options) => {
    const isTagList = shown.length === 0;
    if (isTagList) {
      // Nothing typed: every tag, most used first, with its use count.
      shown.push(
        options.items("").map((item) => `${item.label} ${item.description}`),
      );
      shown.push(options.items("ide").map((item) => item.label));
    }
    const items = options.items(isTagList ? "#alp" : "");
    shown.push(items.map((item) => item.label));
    const item = items[0];
    return { ...(item && { item }), query: "" };
  };
  await fake.commands.get(FIND_COMMAND)!();
  assert.deepEqual(shown, [
    ["#project 2", "#Ideas 1", "#project/alpha 1"],
    ["#Ideas"],
    ["#project/alpha"],
    ["A.md"],
  ]);
  assert.deepEqual(opened, [{ uri: uriOf("A.md") }]);
  await root.dispose();
  assert.equal(fake.commands.has(FIND_COMMAND), false);
});

test("Find Tag in a vault with no tags says so and opens no list", async () => {
  const { root, fake } = await start({ "A.md": "no tags here" });
  let picks = 0;
  fake.dialogs.pick = async () => {
    picks++;
    return undefined;
  };
  const told: string[] = [];
  fake.dialogs.inform = (message) => void told.push(message);
  await fake.commands.get(FIND_COMMAND)!();
  assert.equal(picks, 0);
  assert.deepEqual(told, ["No tags in this vault yet."]);
  await root.dispose();
});

test("every use counts, case variants merge, and excluded files are left out", async () => {
  const notes = {
    "A.md": "#Project/one #project/two #project",
    "B.md": "#PROJECT/one",
    "C.md": "#other",
    "Hidden.md": "#project #secret",
  };
  const nested = await start(notes, { "tags.viewNested": true }, ["Hidden.md"]);
  assert.deepEqual(await render(nested.view.source), [
    ["project (4)", ["one (2)", "two (1)"]],
    "other (1)",
  ]);
  await nested.root.dispose();

  const flat = await start(notes, { "tags.viewNested": false }, ["Hidden.md"]);
  assert.deepEqual(await render(flat.view.source), [
    "project (4)",
    "Project/one (2)",
    "other (1)",
    "project/two (1)",
  ]);
  await flat.root.dispose();
});

test("tags nest until the reader turns nesting off", async () => {
  const notes = {
    "A.md": "#project/alpha and #Ideas",
    "B.md": "---\ntags: [project]\n---\nbody",
  };
  const unset = await start(notes);
  assert.deepEqual(await render(unset.view.source), [
    ["project (2)", ["alpha (1)"]],
    "Ideas (1)",
  ]);
  await unset.root.dispose();
  const flat = await start(notes, { "tags.viewNested": false });
  assert.deepEqual(await render(flat.view.source), [
    "project (2)",
    "Ideas (1)",
    "project/alpha (1)",
  ]);
  await flat.root.dispose();
});

test("the sort commands show the order that is on and cycle to the next, which re-sorts the view", async () => {
  const contexts = new Map<string, unknown>();
  const { root, fake, view } = await start(
    { "A.md": "#alpha #alpha #alpha #beta #beta #Delta #Delta #gamma" },
    {},
    [],
    {},
    (prepared) => {
      prepared.host.hostCommands.execute = async (command, key, value) => {
        if (command === "setContext") {
          contexts.set(String(key), value);
        }
        return undefined;
      };
      prepared.host.settings.access.update = async (key, value) => {
        prepared.settings[key] = value;
        return "user";
      };
    },
  );
  const order = async () => (await render(view.source)).map(String);
  const onNow = () =>
    SORT_ORDERS.filter((candidate) => contexts.get(SORT_CONTEXTS[candidate]));
  assert.deepEqual(await order(), [
    "alpha (3)",
    "beta (2)",
    "Delta (2)",
    "gamma (1)",
  ]);
  assert.deepEqual(onNow(), ["frequency"]);
  assert.equal(contexts.get(NESTED_CONTEXT), true);

  const expected = [
    ["frequencyReverse", ["gamma (1)", "beta (2)", "Delta (2)", "alpha (3)"]],
    ["name", ["alpha (3)", "beta (2)", "Delta (2)", "gamma (1)"]],
    ["nameReverse", ["gamma (1)", "Delta (2)", "beta (2)", "alpha (3)"]],
    ["frequency", ["alpha (3)", "beta (2)", "Delta (2)", "gamma (1)"]],
  ] as const;
  let current: (typeof SORT_ORDERS)[number] = "frequency";
  for (const [next, labels] of expected) {
    await fake.commands.get(SORT_COMMANDS[current])!();
    await wait(350);
    assert.equal(fake.settings["tags.viewSort"], next);
    assert.deepEqual(onNow(), [next]);
    assert.deepEqual(await order(), labels);
    current = next;
  }
  await root.dispose();
  await wait();
  for (const key of [...Object.values(SORT_CONTEXTS), NESTED_CONTEXT]) {
    assert.ok(contexts.has(key));
    assert.equal(contexts.get(key), undefined, key);
  }
});

test("an empty vault says so", async () => {
  const { root, view } = await start({ "A.md": "no tags" });
  assert.deepEqual(await render(view.source), []);
  assert.equal(view.message, "No tags in this vault yet.");
  await root.dispose();
});

test("a hidden Tags view looks up no vault until it is shown", async () => {
  const fake = fakeViews();
  const { vaults } = memoryVaults({ "A.md": "#tag" });
  const lookups: string[] = [];
  const forWorkspace = vaults.forWorkspace.bind(vaults);
  const locate = vaults.locate.bind(vaults);
  vaults.forWorkspace = () => {
    lookups.push("workspace");
    return forWorkspace();
  };
  vaults.locate = (uri) => {
    lookups.push("locate");
    return locate(uri);
  };
  let show = (_visible: boolean) => {};
  const host = hostWith(fake);
  const tree = host.views.tree.bind(host.views);
  host.views.tree = (id, source) => ({
    ...tree(id, source),
    visible: false,
    onVisibilityChanged: (listener) => {
      show = listener;
      return () => {};
    },
  });
  const root = createRoot();
  provideHostServices(root, host);
  root.provide("vaults", vaults);
  root.plugin(tagsViewHost);
  await root.settled();
  await wait();
  assert.deepEqual(lookups, []);
  assert.deepEqual(await render(fake.trees.get(VIEW_ID)!.source), []);

  show(true);
  await wait();
  assert.deepEqual(lookups, ["workspace"]);
  assert.deepEqual(await render(fake.trees.get(VIEW_ID)!.source), ["tag (1)"]);
  await root.dispose();
});

test("Find Tag with the Tags view hidden lists the tags of a vault it starts indexing", async () => {
  const fake = fakeViews();
  const { vaults, index } = memoryVaults({});
  const vault = (await vaults.forWorkspace())!;
  vault.settled = async () => {
    index.replaceFiles([
      { uri: uriOf("A.md"), path: "A.md", mtime: 1, size: 1 },
    ]);
    index.setMetadata("A.md", metadata("#project"));
  };
  const host = hostWith(fake);
  const tree = host.views.tree.bind(host.views);
  host.views.tree = (id, source) => ({
    ...tree(id, source),
    visible: false,
    onVisibilityChanged: () => () => {},
  });
  const root = createRoot();
  provideHostServices(root, host);
  root.provide("vaults", vaults);
  root.plugin(tagsViewHost);
  await root.settled();
  const shown: string[][] = [];
  fake.dialogs.pick = async (options) => {
    shown.push(options.items("").map((item) => item.label));
    return undefined;
  };
  const told: string[] = [];
  fake.dialogs.inform = (message) => void told.push(message);
  await fake.commands.get(FIND_COMMAND)!();
  assert.deepEqual(told, []);
  assert.deepEqual(shown, [["#project"]]);
  await root.dispose();
});

test("the Tags view follows the tags plugin's enabled setting", async () => {
  const fake = fakeViews({ "plugins.tags.enabled": false });
  const { vaults } = memoryVaults({ "A.md": "#tag" });
  const root = createRoot();
  const host = hostWith(fake);
  const listeners = new Set<() => void>();
  host.settings.onChange = (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const reconfigure = () => listeners.forEach((listener) => listener());
  provideHostServices(root, host);
  root.provide("vaults", vaults);
  workbenchFeatures(root, host.settings, [
    { manifest: tagsManifest, plugin: tagsViewHost },
  ]);
  await wait();
  assert.equal(fake.trees.has(VIEW_ID), false);
  fake.settings["plugins.tags.enabled"] = true;
  reconfigure();
  await wait();
  assert.equal(fake.trees.get(VIEW_ID)?.disposed, false);
  fake.settings["plugins.tags.enabled"] = false;
  reconfigure();
  await wait();
  assert.equal(fake.trees.get(VIEW_ID)?.disposed, true);
  await root.dispose();
});

test("the tags tree is rebuilt only when a tag, a file or an option changed", async () => {
  const { index } = memoryVaults({ "A.md": "#one", "B.md": "#two #two" });
  type Index = typeof index;
  const tree = new TagsTree();
  const options = { sort: "frequency" as const, nested: true };
  assert.equal(tree.update(index, options), true);
  const shown = await render(tree);

  // Typing that moves no tag: the same tree, not rebuilt.
  index.setMetadata("A.md", metadata("words first, #one"));
  assert.equal(tree.update(index, options), false);
  assert.deepEqual(await render(tree), shown);

  const fresh = async (change: (target: Index) => void) => {
    const other = memoryVaults({ "A.md": "#one", "B.md": "#two #two" }).index;
    change(other);
    const copy = new TagsTree();
    copy.update(other, options);
    return render(copy);
  };
  index.setMetadata("A.md", metadata("#one #three"));
  assert.equal(tree.update(index, options), true);
  assert.deepEqual(
    await render(tree),
    await fresh((other) => other.setMetadata("A.md", metadata("#one #three"))),
  );
  const hide = (target: Index) =>
    target.upsertFile({ ...target.file("B.md")!, excluded: true });
  hide(index);
  assert.equal(tree.update(index, options), true);
  assert.deepEqual(
    await render(tree),
    await fresh((other) => {
      other.setMetadata("A.md", metadata("#one #three"));
      hide(other);
    }),
  );
  assert.equal(tree.update(index, { ...options, nested: false }), true);
  assert.equal(tree.update(index, { ...options, nested: false }), false);
  assert.equal(tree.update(index, { sort: "name", nested: false }), true);
});
