import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { metadata } from "../../../src/markdown/metadata";
import { provideHostServices, type TreeNode } from "../../../src/shared/host";
import type { Vault, VaultIndex, Vaults } from "../../../src/plugins/vault/api";
import { propertiesViewHost } from "../../../src/plugins/properties/view";
import { sharedStores } from "../../../src/plugins/properties/host";
import {
  LIST_NOTES_COMMAND,
  RENAME_COMMAND,
  ROW_CONTEXT,
  SHOW_COMMAND,
  SORT_COMMANDS,
  SORT_CONTEXTS,
  VIEW_ID,
} from "../../../src/plugins/properties/view-ids";
import { PROPERTY_SORT_ORDERS } from "../../../src/markdown/properties/census";
import { fakeViews, memoryVaults, ROOT, uriOf, wait } from "../views/fakes";

/** How often the view walked the vault or read a note's properties. */
interface Reads {
  files: number;
  metadata: number;
}

/** Count the index reads that cost the vault's size or a note's properties. */
function countReads(index: VaultIndex): Reads {
  const reads = { files: 0, metadata: 0 };
  const { files, metadata: read } = index;
  index.files = () => {
    reads.files++;
    return files.call(index);
  };
  index.metadata = (path) => {
    reads.metadata++;
    return read.call(index, path);
  };
  return reads;
}

function memoryStorage() {
  const values = new Map<string, unknown>();
  return {
    get: <T>(key: string, fallback: T): T =>
      values.has(key) ? (values.get(key) as T) : fallback,
    update: async (key: string, value: unknown) => {
      values.set(key, value);
    },
  };
}

async function start(
  notes: Record<string, string>,
  options: {
    visible?: boolean;
    vaults?: Vaults;
    prepare?: (fake: ReturnType<typeof fakeViews>) => void;
  } = {},
) {
  const fake = fakeViews({}, { viewsVisible: options.visible ?? true });
  const storage = memoryStorage();
  fake.host.storage = storage;
  options.prepare?.(fake);
  const memory = memoryVaults(notes);
  const vaults = options.vaults ?? memory.vaults;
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
  const reads = countReads(memory.index);
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(propertiesViewHost);
  await root.settled();
  await wait();
  const view = fake.trees.get(VIEW_ID)!;
  const rows = async () =>
    ((await view.source.roots()) as TreeNode[]).map(
      (node) => `${node.label} (${node.description})`,
    );
  return { root, fake, memory, view, rows, reads, lookups, storage };
}

const NOTES = {
  "A.md": "---\nstatus: done\ndue: 2026-01-01\n---\nbody",
  "B.md": "---\nStatus: open\n---\nbody",
  "C.md": "---\nstatus: open\ntags: [x]\n---\nbody",
};

test("a hidden view looks up no vault and reads no note until it is first shown", async () => {
  const { root, view, rows, reads, lookups } = await start(NOTES, {
    visible: false,
  });
  assert.equal(lookups.count, 0);
  assert.deepEqual(reads, { files: 0, metadata: 0 });
  root.emit("vault/resolved", ROOT);
  await wait(350);
  assert.deepEqual(reads, { files: 0, metadata: 0 });

  view.show(true);
  await wait();
  assert.deepEqual(await rows(), ["status (3)", "due (1)", "tags (1)"]);
  await root.dispose();
});

test("rows show the count, an icon and the type, and a click lists the notes with the property", async () => {
  let placeholder = "";
  const { root, fake, view, memory } = await start(NOTES, {
    prepare: (prepared) => {
      prepared.host.dialogs.pick = async (options) => {
        placeholder = options.placeholder;
        const items = options.items("");
        return { item: items[1]!, query: "" };
      };
    },
  });
  const [status, due, tags] = (await view.source.roots()) as TreeNode[];
  assert.equal(status!.icon, "symbol-text");
  assert.equal(status!.tooltip, "Type: Text (inferred)");
  assert.equal(status!.contextValue, ROW_CONTEXT);
  assert.equal(due!.icon, "calendar");
  assert.equal(tags!.tooltip, "Type: Tags");

  await fake.commands.get(status!.command!.id)!(...status!.command!.args!);
  assert.equal(placeholder, "status — 3 notes");
  assert.deepEqual(memory.opened, [{ uri: uriOf("B.md") }]);
  await root.dispose();
});

test("the sort items show the order that is on and cycle to the next", async () => {
  const contexts = new Map<string, unknown>();
  const { root, fake, rows } = await start(
    { "A.md": "---\nb: 1\nc: 1\n---\n", "B.md": "---\nc: 1\na: 1\n---\n" },
    {
      prepare: (prepared) => {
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
    },
  );
  const onNow = () =>
    PROPERTY_SORT_ORDERS.filter((order) => contexts.get(SORT_CONTEXTS[order]));
  assert.deepEqual(onNow(), ["frequency"]);
  assert.deepEqual(await rows(), ["c (2)", "a (1)", "b (1)"]);
  const expected = [
    ["frequencyReverse", ["a (1)", "b (1)", "c (2)"]],
    ["name", ["a (1)", "b (1)", "c (2)"]],
    ["nameReverse", ["c (2)", "b (1)", "a (1)"]],
    ["frequency", ["c (2)", "a (1)", "b (1)"]],
  ] as const;
  let current: (typeof PROPERTY_SORT_ORDERS)[number] = "frequency";
  for (const [next, labels] of expected) {
    await fake.commands.get(SORT_COMMANDS[current])!();
    assert.equal(fake.settings["properties.viewSort"], next);
    assert.deepEqual(onNow(), [next]);
    assert.deepEqual(await rows(), labels);
    current = next;
  }
  await root.dispose();
});

test("typing in a note's body with the view visible walks no vault and reads no note's properties", async () => {
  const { root, memory, rows, reads } = await start(NOTES);
  assert.deepEqual(await rows(), ["status (3)", "due (1)", "tags (1)"]);
  reads.files = 0;
  reads.metadata = 0;
  for (const typed of ["body!", "body!!", "body!! more"]) {
    const text = `---\nstatus: done\ndue: 2026-01-01\n---\n${typed}`;
    memory.index.setMetadata("A.md", metadata(text), text);
    root.emit("vault/resolved", ROOT);
    await wait(350);
  }
  assert.deepEqual(reads, { files: 0, metadata: 0 });

  // A changed header costs that note only.
  const text = "---\nstatus: done\npriority: 1\n---\nbody";
  memory.index.setMetadata("A.md", metadata(text), text);
  root.emit("vault/resolved", ROOT);
  await wait(350);
  assert.deepEqual(reads, { files: 0, metadata: 1 });
  assert.deepEqual(await rows(), ["status (3)", "priority (1)", "tags (1)"]);
  await root.dispose();
});

test("hiding the view drops what it built, and showing it again builds it once", async () => {
  const { root, view, memory, rows, reads } = await start(NOTES);
  view.show(false);
  reads.files = 0;
  reads.metadata = 0;
  const text = "---\nother: 1\n---\n";
  memory.index.setMetadata("B.md", metadata(text), text);
  root.emit("vault/resolved", ROOT);
  await wait(350);
  assert.deepEqual(reads, { files: 0, metadata: 0 });
  view.show(true);
  await wait();
  assert.equal(reads.files, 1);
  assert.deepEqual(await rows(), [
    "status (2)",
    "due (1)",
    "other (1)",
    "tags (1)",
  ]);
  await root.dispose();
});

/** Two vaults, each answering for its own notes. */
function twoVaults(slowFirst?: Promise<void>) {
  const first = memoryVaults({ "A.md": "---\nalpha: 1\n---\n" });
  const second = memoryVaults(
    { "B.md": "---\nbeta: 1\n---\n" },
    "memory:///other",
  );
  const vaultFor = (uri: string): Vault =>
    uri.startsWith("memory:///other/")
      ? second.vaults.all()[0]!
      : first.vaults.all()[0]!;
  const vaults: Vaults = {
    ...first.vaults,
    locate: async (uri) => {
      const vault = vaultFor(uri);
      if (vault === first.vaults.all()[0] && slowFirst) {
        await slowFirst;
      }
      return { vault, path: vault.pathOf(uri)! };
    },
    all: () => [first.vaults.all()[0]!, second.vaults.all()[0]!],
  };
  return vaults;
}

test("the view follows the active note into another vault, and its rows act on their own vault", async () => {
  const { root, fake, rows } = await start({}, { vaults: twoVaults() });
  fake.setActive(uriOf("A.md"));
  await wait(350);
  assert.deepEqual(await rows(), ["alpha (1)"]);
  fake.setActive("memory:///other/B.md");
  await wait(350);
  assert.deepEqual(await rows(), ["beta (1)"]);
  const [beta] = (await fake.trees.get(VIEW_ID)!.source.roots()) as TreeNode[];
  assert.deepEqual(beta!.command!.args, ["memory:///other", "beta"]);
  await root.dispose();
});

test("a slow lookup of a vault the reader has left does not replace the rows", async () => {
  let release!: () => void;
  const slow = new Promise<void>((resolve) => (release = resolve));
  const { root, fake, rows } = await start({}, { vaults: twoVaults(slow) });
  fake.setActive(uriOf("A.md"));
  await wait(350);
  fake.setActive("memory:///other/B.md");
  await wait(350);
  assert.deepEqual(await rows(), ["beta (1)"]);
  release();
  await wait();
  assert.deepEqual(await rows(), ["beta (1)"]);
  await root.dispose();
});

test("a type chosen for a property shows on its row", async () => {
  const { root, fake, rows, storage, view } = await start(NOTES);
  assert.deepEqual(await rows(), ["status (3)", "due (1)", "tags (1)"]);
  await sharedStores(storage).types.set(ROOT, "due", "text");
  await wait();
  const due = ((await view.source.roots()) as TreeNode[])[1]!;
  assert.equal(due.tooltip, "Type: Text");
  assert.equal(due.icon, "symbol-text");
  assert.ok(fake.commands.has(SHOW_COMMAND));
  await root.dispose();
});

test("the commands answer before any Lumiere editor, and Rename ignores a row of a vault that is gone", async () => {
  const { root, fake } = await start(NOTES, { visible: false });
  for (const command of [SHOW_COMMAND, LIST_NOTES_COMMAND, RENAME_COMMAND]) {
    assert.ok(fake.commands.has(command), command);
  }
  await fake.commands.get(RENAME_COMMAND)!({
    id: JSON.stringify(["property", "memory:///gone", "status"]),
  });
  await fake.commands.get(RENAME_COMMAND)!({ id: "not a row" });
  assert.deepEqual(fake.prompts, []);
  await root.dispose();
});
