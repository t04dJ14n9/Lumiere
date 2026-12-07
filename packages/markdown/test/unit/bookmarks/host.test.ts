import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { provideHostServices, type TreeNode } from "../../../src/shared/host";
import type { ObsidianConfigFiles } from "../../../src/plugins/obsidianCompat/api";
import type { Vaults } from "../../../src/plugins/vault/api";
import { bookmarksHost } from "../../../src/plugins/bookmarks/host";
import {
  OPEN_COMMAND,
  VIEW_ID,
  type BookmarksTree,
} from "../../../src/plugins/bookmarks/tree";
import { fakeViews, render, wait } from "../views/fakes";
import { SAMPLE_TEXT } from "./sample";

const VAULT_A = "file:///work/a";
const VAULT_B = "file:///work/b";

/** Obsidian's config files of two vaults, by vault root, in memory. */
function configFiles() {
  const texts = new Map<string, string | Error>();
  const log: string[] = [];
  const watchers = new Map<string, Set<() => void>>();
  const hooks: {
    beforeRead?: ((root: string) => Promise<void>) | undefined;
    watchFailure?: Error | undefined;
  } = {};
  const files: ObsidianConfigFiles = {
    async read(root, file) {
      assert.equal(file, "bookmarks.json");
      log.push(`read ${root}`);
      await hooks.beforeRead?.(root);
      const value = texts.get(root);
      if (value instanceof Error) {
        throw value;
      }
      return value;
    },
    watch(root, file, changed) {
      assert.equal(file, "bookmarks.json");
      if (hooks.watchFailure) {
        throw hooks.watchFailure;
      }
      log.push(`watch ${root}`);
      const listeners = watchers.get(root) ?? new Set();
      watchers.set(root, listeners);
      listeners.add(changed);
      return () => {
        log.push(`unwatch ${root}`);
        listeners.delete(changed);
      };
    },
  };
  return {
    files,
    texts,
    log,
    hooks,
    /** The file changes on disk: its watchers hear of it. */
    async change(root: string, text: string) {
      texts.set(root, text);
      for (const listener of watchers.get(root) ?? []) {
        listener();
      }
      await wait();
    },
  };
}

interface StartOptions {
  visible?: boolean;
  settings?: Record<string, unknown>;
  missing?: readonly string[];
}

async function start(options: StartOptions = {}) {
  const fake = fakeViews({}, { viewsVisible: options.visible ?? true });
  const config = configFiles();
  config.texts.set(VAULT_A, SAMPLE_TEXT);
  const lookups: string[] = [];
  const lookupGate: { promise?: Promise<void> | undefined } = {};
  const vaults = {
    async rootOf(uri: string) {
      lookups.push(uri);
      await lookupGate.promise;
      return [VAULT_A, VAULT_B].find((root) => uri.startsWith(`${root}/`));
    },
  } as Vaults;
  const opened: unknown[][] = [];
  const executed: unknown[][] = [];
  const informed: string[] = [];
  const errors: string[] = [];
  const confirmed: string[] = [];
  const authorized: string[] = [];
  const missing = new Set(options.missing ?? []);
  const folder = { value: ".obsidian" };
  const host = fake.host;
  Object.assign(host.navigation, {
    open: async (...args: unknown[]) => {
      opened.push(args);
    },
    external: async (href: string) => {
      opened.push(["external", href]);
      return true;
    },
    confirm: async (message: string) => {
      confirmed.push(message);
      return true;
    },
  });
  Object.assign(host.workspace, {
    folders: () => [VAULT_A],
    stat: async (uri: string) => {
      if (missing.has(uri)) {
        throw Object.assign(new Error("Missing"), { code: "FileNotFound" });
      }
      return { mtime: 0, symbolicLink: false };
    },
    files: {
      ...host.workspace.files,
      async authorize(root: string, uri: string) {
        authorized.push(uri);
        if (uri.includes("/linked/")) {
          throw new Error("Path escapes the vault through a symlink");
        }
      },
    },
  });
  host.hostCommands.execute = async (...args: unknown[]) => {
    executed.push(args);
  };
  host.dialogs.inform = (message) => informed.push(message);
  host.dialogs.error = (message) => errors.push(message);
  const settingListeners = new Set<() => void>();
  host.settings.onChange = (listener) => {
    settingListeners.add(listener);
    return () => {
      settingListeners.delete(listener);
    };
  };
  Object.assign(host.settings.effective, {
    get: (key: string, fallback: unknown) =>
      key === "obsidianCompat.configFolder" ? folder.value : fallback,
  });
  const root = createRoot();
  provideHostServices(root, host);
  root.provide("vaults", vaults);
  root.provide("obsidianConfigFiles", config.files);
  root.plugin(bookmarksHost);
  await root.settled();
  const view = fake.trees.get(VIEW_ID)!;
  const source = view.source as BookmarksTree;
  return {
    root,
    fake,
    config,
    lookups,
    lookupGate,
    opened,
    executed,
    informed,
    errors,
    confirmed,
    authorized,
    view,
    source,
    /** Click a row, as VS Code runs its command. */
    async click(node: TreeNode) {
      await fake.commands.get(OPEN_COMMAND)!(...(node.command?.args ?? []));
    },
    async row(label: string): Promise<TreeNode> {
      const find = async (nodes: TreeNode[]): Promise<TreeNode | undefined> => {
        for (const node of nodes) {
          if (node.label === label) {
            return node;
          }
          const inner = await find(await source.children(node));
          if (inner) {
            return inner;
          }
        }
        return undefined;
      };
      const node = await find(await source.roots());
      assert.ok(node, `a row labelled ${label}`);
      return node;
    },
    async setConfigFolder(value: string) {
      folder.value = value;
      settingListeners.forEach((listener) => listener());
      await wait();
    },
  };
}

test("starting the view reads, watches and looks up nothing", async () => {
  for (const visible of [false, true]) {
    const { root, config, lookups } = await start({ visible });
    await wait();
    assert.deepEqual(config.log, []);
    assert.deepEqual(lookups, []);
    await root.dispose();
  }
});

test("expanding the view finds the vault, watches its bookmarks.json and then reads it", async () => {
  const { root, config, lookups, view, source } = await start();
  assert.deepEqual(await render(source), [
    "Plan",
    "Plan (Goals)",
    "The key paragraph (^a1b2c3)",
    "Projects",
    "tag:#todo (Search)",
    "Project graph",
    "Obsidian",
    ["Reading", ["Dune.pdf", ["Later", ["Later"]]]],
    "canvas-card (Not supported)",
  ]);
  assert.deepEqual(lookups, [`${VAULT_A}/`]);
  assert.deepEqual(config.log, [`watch ${VAULT_A}`, `read ${VAULT_A}`]);
  assert.equal(view.message, undefined);
  await root.dispose();
  assert.deepEqual(config.log.at(-1), `unwatch ${VAULT_A}`);
});

test("rows show their files, and groups start closed", async () => {
  const { root, source } = await start();
  const [file, heading, , folder, search, graph, url, group] =
    await source.roots();
  assert.equal(file!.resourceUri, `${VAULT_A}/Notes/Plan.md`);
  assert.equal(heading!.icon, "symbol-string");
  assert.equal(heading!.tooltip, "Notes/Plan.md#Goals");
  assert.equal(folder!.resourceUri, `${VAULT_A}/Projects`);
  assert.equal(folder!.icon, "folder");
  assert.equal(search!.tooltip, "Lumiere cannot open saved searches yet.");
  assert.equal(graph!.tooltip, "Lumiere cannot open saved graph views yet.");
  assert.equal(url!.tooltip, "https://obsidian.md");
  assert.equal(group!.expanded, false);
  assert.equal(group!.command, undefined);
  await root.dispose();
});

test("identical bookmarks get rows of their own, each knowing its bookmark", async () => {
  const { root, config, source } = await start();
  config.texts.set(
    VAULT_A,
    JSON.stringify({
      items: [
        { type: "file", path: "A.md" },
        { type: "file", path: "A.md" },
        { type: "group", title: "G", items: [{ type: "file", path: "A.md" }] },
      ],
    }),
  );
  const [first, second, group] = await source.roots();
  const [inner] = source.children(group!);
  assert.equal(
    new Set([first, second, group, inner].map((n) => n!.id)).size,
    4,
  );
  assert.deepEqual(source.identity(second!), {
    type: "file",
    target: "A.md",
    groupPath: [],
  });
  assert.deepEqual(source.identity(inner!)?.groupPath, ["G"]);
  await root.dispose();
});

test("a vault without bookmarks.json shows an empty view that says so", async () => {
  const { root, config, view, source } = await start();
  config.texts.delete(VAULT_A);
  assert.deepEqual(await source.roots(), []);
  assert.equal(view.message, "This vault has no bookmarks yet.");
  await root.dispose();
});

test("a change on disk is read again; broken JSON keeps the last good bookmarks", async () => {
  const { root, config, view, source } = await start();
  await source.roots();
  await config.change(
    VAULT_A,
    JSON.stringify({ items: [{ type: "file", path: "New.md" }] }),
  );
  assert.deepEqual(await render(source), ["New"]);
  await config.change(VAULT_A, '{"items": [');
  assert.deepEqual(await render(source), ["New"]);
  assert.match(view.message ?? "", /^Could not read bookmarks\.json: /);
  await config.change(VAULT_A, JSON.stringify({ items: [] }));
  await source.roots();
  assert.equal(view.message, "This vault has no bookmarks yet.");
  await root.dispose();
});

test("a read that finishes after a newer one is dropped", async () => {
  const { root, config, source } = await start();
  await source.roots();
  let releaseFirst!: () => void;
  const first = new Promise<void>((resolve) => (releaseFirst = resolve));
  config.hooks.beforeRead = () => {
    config.hooks.beforeRead = undefined;
    return first;
  };
  config.texts.set(VAULT_A, JSON.stringify({ items: [] }));
  const stale = config.change(VAULT_A, JSON.stringify({ items: [] }));
  await config.change(
    VAULT_A,
    JSON.stringify({ items: [{ type: "file", path: "Latest.md" }] }),
  );
  config.texts.set(VAULT_A, JSON.stringify({ items: [] }));
  releaseFirst();
  await stale;
  await wait();
  assert.deepEqual(await render(source), ["Latest"]);
  await root.dispose();
});

test("switching to a note in another vault shows that vault's bookmarks and stops watching the first", async () => {
  const { root, fake, config, source } = await start();
  config.texts.set(
    VAULT_B,
    JSON.stringify({ items: [{ type: "folder", path: "B stuff" }] }),
  );
  await source.roots();
  fake.setActive(`${VAULT_A}/Notes/Other.md`);
  await wait();
  await source.roots();
  assert.deepEqual(config.log, [`watch ${VAULT_A}`, `read ${VAULT_A}`]);
  fake.setActive(`${VAULT_B}/Note.md`);
  await wait();
  assert.deepEqual(await render(source), ["B stuff"]);
  assert.deepEqual(config.log.slice(2), [
    `unwatch ${VAULT_A}`,
    `watch ${VAULT_B}`,
    `read ${VAULT_B}`,
  ]);
  await root.dispose();
});

test("a note switch before the view was ever expanded looks nothing up", async () => {
  const { root, fake, config, lookups } = await start({ visible: false });
  fake.setActive(`${VAULT_B}/Note.md`);
  await wait();
  assert.deepEqual(lookups, []);
  assert.deepEqual(config.log, []);
  await root.dispose();
});

test("another config folder reads its own bookmarks.json", async () => {
  const { root, config, source, setConfigFolder } = await start();
  await source.roots();
  await setConfigFolder(".obsidian");
  assert.equal(config.log.length, 2);
  await setConfigFolder(".obsidian-work");
  assert.deepEqual(config.log.slice(2), [
    `unwatch ${VAULT_A}`,
    `watch ${VAULT_A}`,
    `read ${VAULT_A}`,
  ]);
  await root.dispose();
});

test("a note, heading or block bookmark opens in its own vault at its fragment", async () => {
  const { root, fake, opened, authorized, source, click } = await start();
  const [file, heading, block] = await source.roots();
  // The active note is in another vault: the bookmark's own vault still opens it.
  fake.setActive(`${VAULT_B}/Note.md`);
  await click(file!);
  await click(heading!);
  await click(block!);
  const uri = `${VAULT_A}/Notes/Plan.md`;
  assert.deepEqual(opened, [
    [VAULT_A, uri, "", "here"],
    [VAULT_A, uri, "Goals", "here"],
    [VAULT_A, uri, "^a1b2c3", "here"],
  ]);
  assert.deepEqual(authorized, [uri, uri, uri]);
  await root.dispose();
});

test("a folder bookmark is shown in the Explorer", async () => {
  const { root, executed, opened, click, row } = await start();
  await click(await row("Projects"));
  assert.deepEqual(executed, [["revealInExplorer", `${VAULT_A}/Projects`]]);
  assert.deepEqual(opened, []);
  await root.dispose();
});

test("a URL bookmark opens through the link policy", async () => {
  const { root, config, opened, confirmed, errors, source, click } =
    await start();
  config.texts.set(
    VAULT_A,
    JSON.stringify({
      items: [
        { type: "url", url: "https://obsidian.md" },
        { type: "url", url: "zotero://select/item" },
        { type: "url", url: "javascript:alert(1)" },
        { type: "url", url: "obsidian.md" },
      ],
    }),
  );
  const [web, app, script, bare] = await source.roots();
  await click(web!);
  assert.deepEqual(confirmed, []);
  await click(app!);
  assert.equal(confirmed.length, 1);
  await click(script!);
  await click(bare!);
  assert.deepEqual(opened, [
    ["external", "https://obsidian.md"],
    ["external", "zotero://select/item"],
  ]);
  assert.equal(errors.length, 2);
  assert.equal(
    errors[0],
    "Lumiere does not open javascript links from bookmarks: javascript:alert(1)",
  );
  assert.match(errors[1]!, /not a URL: obsidian\.md/);
  await root.dispose();
});

test("search, graph and unknown bookmarks explain that they cannot open yet", async () => {
  const { root, opened, executed, informed, click, row } = await start();
  await click(await row("tag:#todo"));
  await click(await row("Project graph"));
  await click(await row("canvas-card"));
  assert.deepEqual(informed, [
    "Lumiere cannot open saved searches yet. This bookmark searches for: tag:#todo",
    "Lumiere cannot open saved graph views yet.",
    "Lumiere cannot open this kind of bookmark (canvas-card).",
  ]);
  assert.deepEqual([...opened, ...executed], []);
  await root.dispose();
});

test("a bookmark whose file is gone keeps its row, marked missing until the file changes", async () => {
  const { root, config, opened, errors, source, click } = await start({
    missing: [`${VAULT_A}/Notes/Plan.md`],
  });
  const [file] = await source.roots();
  await click(file!);
  assert.deepEqual(opened, []);
  assert.deepEqual(errors, ["Notes/Plan.md no longer exists."]);
  const [marked] = await source.roots();
  assert.equal(marked!.description, "Missing");
  await config.change(VAULT_A, SAMPLE_TEXT);
  const [unmarked] = await source.roots();
  assert.equal(unmarked!.description, undefined);
  await root.dispose();
});

test("a bookmark that leads out of its vault is refused", async () => {
  const { root, config, opened, executed, errors, source, click } =
    await start();
  config.texts.set(
    VAULT_A,
    JSON.stringify({
      items: [
        { type: "file", path: "../b/Secret.md" },
        { type: "folder", path: "linked/inside" },
      ],
    }),
  );
  const [escaping, linked] = await source.roots();
  assert.equal(escaping!.resourceUri, undefined);
  await click(escaping!);
  await click(linked!);
  assert.deepEqual([...opened, ...executed], []);
  assert.deepEqual(errors, [
    "Could not open the bookmark: This bookmark points outside its vault.",
    "Could not open the bookmark: Path escapes the vault through a symlink",
  ]);
  await root.dispose();
});

test("with no folder or note open, the view says what to open", async () => {
  const { root, fake, view, source } = await start();
  fake.host.workspace.folders = () => [];
  assert.deepEqual(await source.roots(), []);
  assert.equal(
    view.message,
    "Open a note or a folder to see its vault's bookmarks.",
  );
  await root.dispose();
});

test("a tab switch during the first lookup shows the vault switched to", async () => {
  const { root, fake, config, lookupGate, source } = await start();
  config.texts.set(
    VAULT_B,
    JSON.stringify({ items: [{ type: "folder", path: "B stuff" }] }),
  );
  let release!: () => void;
  lookupGate.promise = new Promise<void>((resolve) => (release = resolve));
  fake.setActive(`${VAULT_A}/Note.md`);
  const first = source.roots();
  fake.setActive(`${VAULT_B}/Note.md`);
  const second = source.roots();
  lookupGate.promise = undefined;
  release();
  await Promise.all([first, second]);
  await wait();
  assert.deepEqual(await render(source), ["B stuff"]);
  assert.deepEqual(config.log, [`watch ${VAULT_B}`, `read ${VAULT_B}`]);
  await root.dispose();
});

test("a config folder that cannot be watched is reported, and correcting it watches again", async () => {
  const { root, config, view, source, setConfigFolder } = await start();
  await source.roots();
  config.hooks.watchFailure = new Error(
    "Obsidian configuration folder must be inside the vault.",
  );
  await setConfigFolder("../outside");
  await source.roots();
  assert.match(view.message ?? "", /must be inside the vault/);
  config.hooks.watchFailure = undefined;
  await setConfigFolder(".obsidian");
  await source.roots();
  assert.equal(config.log.at(-2), `watch ${VAULT_A}`);
  assert.equal(config.log.at(-1), `read ${VAULT_A}`);
  assert.equal(view.message, undefined);
  await root.dispose();
});

test("a row marked missing in one vault is not missing in another", async () => {
  const { root, fake, config, source, click } = await start({
    missing: [`${VAULT_A}/Notes/Plan.md`],
  });
  config.texts.set(VAULT_B, SAMPLE_TEXT);
  const [file] = await source.roots();
  await click(file!);
  assert.equal((await source.roots())[0]!.description, "Missing");
  fake.setActive(`${VAULT_B}/Note.md`);
  await wait();
  assert.equal((await source.roots())[0]!.description, undefined);
  await root.dispose();
});

test("a JSON file without an items list says so in the reader's language", async () => {
  const { root, config, view, source } = await start();
  config.texts.set(VAULT_A, "{}");
  await source.roots();
  assert.equal(
    view.message,
    "Could not read bookmarks.json: it has no list of items. The bookmarks shown are the last ones read.",
  );
  await root.dispose();
});
