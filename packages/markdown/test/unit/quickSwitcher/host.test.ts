import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { quickSwitcherHost } from "../../../src/plugins/quickSwitcher/host";
import {
  RECENT_KEY,
  readRecent,
} from "../../../src/plugins/quickSwitcher/recent";
import { provideHostServices } from "../../../src/shared/host";
import { fakeViews, memoryVaults } from "../views/fakes";

/** The labels the switcher offers for `query` when the setting is `value`. */
async function offered(value: boolean | undefined, query: string) {
  const settings =
    value === undefined ? {} : { "vault.showUnsupportedFiles": value };
  const fake = fakeViews(settings);
  const { vaults } = memoryVaults({ "Note.md": "", "data.csv": "" });
  let items: ((query: string) => readonly { label: string }[]) | undefined;
  fake.host.dialogs.pick = async (options) => {
    items = options.items as typeof items;
    return undefined;
  };
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(quickSwitcherHost);
  await root.settled();
  await fake.commands.get("vscodian.markdown.quickSwitcher")!();
  const labels = items!(query).map((item) => item.label);
  await root.dispose();
  return labels;
}

test("the quick switcher finds unsupported files only when vault.showUnsupportedFiles is on", async () => {
  assert.deepEqual(await offered(undefined, "data"), [
    "$(new-file) Create “data”",
  ]);
  assert.deepEqual(await offered(false, "data"), ["$(new-file) Create “data”"]);
  assert.deepEqual(await offered(true, "data"), [
    "data.csv",
    "$(new-file) Create “data”",
  ]);
});

/**
 * Run the switcher, pressing `key` (one of the modifier keys' commands, or
 * plain Enter) on the row labelled `label` after typing `query`.
 */
async function accept(key: string | undefined, query: string, label?: string) {
  const fake = fakeViews();
  const { vaults } = memoryVaults({ "Note.md": "", "image.png": "" });
  const opened: { uri: string; options: unknown }[] = [];
  vaults.open = async (uri, options) => {
    opened.push({ uri, options });
  };
  const contexts: unknown[][] = [];
  const executed: string[] = [];
  fake.host.hostCommands.execute = async (id, ...args) => {
    executed.push(id);
    if (id === "setContext") {
      contexts.push(args);
    }
    return undefined;
  };
  fake.host.navigation.resolve = async ({ path }) =>
    `memory:///vault/${path}.md`;
  fake.host.dialogs.pick = async (options) => {
    if (key) {
      await fake.commands.get(key)!();
    }
    const item = options
      .items(query)
      .find((candidate) => candidate.label === label);
    return { ...(item && { item }), query };
  };
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(quickSwitcherHost);
  await root.settled();
  await fake.commands.get("vscodian.markdown.quickSwitcher")!();
  await root.dispose();
  return { opened, contexts, executed };
}

test("Obsidian's modifier keys open the choice in a new tab or to the side, or create the typed name", async () => {
  const note = "memory:///vault/Note.md";
  assert.deepEqual((await accept(undefined, "note", "Note")).opened, [
    { uri: note, options: {} },
  ]);
  const tab = await accept(
    "vscodian.markdown.quickSwitcher.openInNewTab",
    "note",
    "Note",
  );
  assert.deepEqual(tab.opened, [{ uri: note, options: { tab: true } }]);
  // The key accepts the selected row, and only while the switcher is open.
  assert.ok(
    tab.executed.includes("workbench.action.acceptSelectedQuickOpenItem"),
  );
  assert.deepEqual(tab.contexts, [
    ["vscodian.markdown.quickSwitcherOpen", true],
    ["vscodian.markdown.quickSwitcherOpen", false],
  ]);
  assert.deepEqual(
    (await accept("vscodian.markdown.quickSwitcher.openToSide", "note", "Note"))
      .opened,
    [{ uri: note, options: { side: true } }],
  );
  // Shift+Enter creates the typed name even though "Note" is selected.
  assert.deepEqual(
    (await accept("vscodian.markdown.quickSwitcher.create", "No", "Note"))
      .opened,
    [{ uri: "memory:///vault/No.md", options: {} }],
  );
  assert.deepEqual(
    (
      await accept(
        "vscodian.markdown.quickSwitcher.createInNewTab",
        "No",
        "Note",
      )
    ).opened,
    [{ uri: "memory:///vault/No.md", options: { tab: true } }],
  );
});

test("the recent order follows the note in front, the one open at start-up included", async () => {
  const fake = fakeViews();
  const data = new Map<string, unknown>();
  fake.host.storage = {
    get: <T>(key: string, fallback: T) =>
      data.has(key) ? (data.get(key) as T) : fallback,
    update: async (key, value) => {
      data.set(key, value);
    },
  };
  const [a, b] = ["memory:///vault/A.md", "memory:///vault/B.md"];
  fake.setActive(a);
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", memoryVaults({ "A.md": "", "B.md": "" }).vaults);
  root.plugin(quickSwitcherHost);
  await root.settled();
  assert.deepEqual(readRecent(fake.host.storage), [a]);
  fake.setActive(b);
  fake.setActive(a);
  assert.deepEqual(readRecent(fake.host.storage), [a, b]);
  // A tab that is no note leaves the order alone.
  fake.setActive(undefined);
  assert.deepEqual(readRecent(fake.host.storage), [a, b]);
  await root.dispose();
});

test("Enter on the empty switcher goes back to the note left before the one in front", async () => {
  const fake = fakeViews();
  const { vaults } = memoryVaults({ "A.md": "", "B.md": "" });
  const opened: string[] = [];
  vaults.open = async (uri) => {
    opened.push(uri);
  };
  const stored = new Map<string, unknown>();
  fake.host.storage = {
    get: <T>(key: string, fallback: T) =>
      (stored.get(key) as T | undefined) ?? fallback,
    update: async (key, value) => {
      stored.set(key, value);
    },
  };
  fake.host.dialogs.pick = async (options) => ({
    item: options.items("")[0]!,
    query: "",
  });
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(quickSwitcherHost);
  await root.settled();
  fake.setActive("memory:///vault/A.md");
  fake.setActive("memory:///vault/B.md");
  await fake.commands.get("vscodian.markdown.quickSwitcher")!();
  await root.dispose();
  assert.deepEqual(opened, ["memory:///vault/A.md"]);
});

test("Enter on the empty switcher goes back from a PDF in front", async () => {
  const fake = fakeViews();
  const { vaults } = memoryVaults({ "A.md": "", "P.pdf": "" });
  const opened: string[] = [];
  vaults.open = async (uri) => {
    opened.push(uri);
  };
  const stored = new Map<string, unknown>([
    [RECENT_KEY, ["memory:///vault/P.pdf", "memory:///vault/A.md"]],
  ]);
  fake.host.storage = {
    get: <T>(key: string, fallback: T) =>
      (stored.get(key) as T | undefined) ?? fallback,
    update: async (key, value) => {
      stored.set(key, value);
    },
  };
  fake.host.dialogs.pick = async (options) => ({
    item: options.items("")[0]!,
    query: "",
  });
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(quickSwitcherHost);
  await root.settled();
  fake.setActivePdf("memory:///vault/P.pdf");
  await fake.commands.get("vscodian.markdown.quickSwitcher")!();
  await root.dispose();
  assert.deepEqual(opened, ["memory:///vault/A.md"]);
});
