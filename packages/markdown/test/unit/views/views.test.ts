import { provideHostServices } from "../../../src/shared/host";
import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { backlinksHost } from "../../../src/plugins/backlinks/host";
import {
  BacklinksTree,
  OPEN_COMMAND,
  VIEW_ID as backlinksViewId,
} from "../../../src/plugins/backlinks/tree";
import backlinks from "../../../src/plugins/backlinks/manifest";
import { outgoingLinksHost } from "../../../src/plugins/outgoingLinks/host";
import {
  CREATE_COMMAND,
  OutgoingLinksTree,
  VIEW_ID as outgoingLinksViewId,
} from "../../../src/plugins/outgoingLinks/tree";
import outgoingLinks from "../../../src/plugins/outgoingLinks/manifest";
import { workbenchFeatures } from "../../../src/host/workbench-features";
import { MARKDOWN_EDITOR } from "../../../src/shared/editor-provider";
import {
  fakeViews,
  memoryVaults,
  render,
  uriOf,
  wait,
  hostWith,
} from "./fakes";

const notes = {
  "Target.md":
    "---\naliases: [Big Map]\n---\nTarget body [[Missing]] [[Other]] [[Other]]",
  "A.md": "Links [[Target]] twice: [[Target#Part]]",
  "folder/B.md": "One link ![[Target]]",
  "C.md": "Mentions target and the big map, no link.",
  "D.md": "Nothing here.",
  "Other.md": "",
};

test("backlinks list linking notes with context lines, and unlinked mentions on request", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  assert.equal(tree.linkedCount(), 3);
  assert.deepEqual(await render(tree), [
    [
      "Linked mentions (3)",
      [
        [
          "A (2)",
          [
            "Links [[Target]] twice: [[Target#Part]]",
            "Links [[Target]] twice: [[Target#Part]]",
          ],
        ],
        ["B (folder  1)", ["One link ![[Target]]"]],
      ],
    ],
    [
      "Unlinked mentions",
      [
        [
          "C (2)",
          [
            "Mentions target and the big map, no link.",
            "Mentions target and the big map, no link.",
          ],
        ],
      ],
    ],
  ]);
});

test("Unlinked mentions is counted once it has been searched, without a second search", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new BacklinksTree(vaults);
  let counted = 0;
  tree.onUnlinkedCounted = () => counted++;
  await tree.setTarget(uriOf("Target.md"));
  const unlinked = async () => (await tree.roots())[1]!;
  assert.equal((await unlinked()).description, undefined);
  await tree.children(await unlinked());
  assert.equal((await unlinked()).description, "2");
  await tree.children(await unlinked());
  assert.equal(counted, 1);
  await tree.setTarget(uriOf("D.md"));
  assert.equal((await unlinked()).description, undefined);
});

test("a line opens its note at the mention", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  const [linked] = await tree.roots();
  const [fileA] = await tree.children(linked!);
  const [first] = await tree.children(fileA!);
  assert.deepEqual(first!.command?.args, [
    uriOf("A.md"),
    notes["A.md"].indexOf("[[Target]]"),
  ]);
});

test("linking and mentioning notes start open, and their names open them at the first mention", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  for (const group of await tree.roots()) {
    const [file] = await tree.children(group);
    assert.equal(file!.expanded, true);
    const [first] = await tree.children(file!);
    assert.deepEqual(file!.command, first!.command);
  }
  const forward = new OutgoingLinksTree(vaults);
  await forward.setNote(uriOf("C.md"));
  const unlinked = (await forward.roots()).find(
    (node) => node.id === "unlinked",
  )!;
  assert.equal((await forward.children(unlinked))[0]!.expanded, true);
});

test("a note whose link is gone from its text opens without a position", async () => {
  const { vaults, opened } = memoryVaults({
    "Target.md": "",
    "P.md": "[[Target]]",
  });
  // The index has yet to read the edit that took the link away.
  vaults.text = async () => "";
  const fake = fakeViews({ "plugins.backlinks.enabled": true });
  const root = createRoot();
  root.provide("vaults", vaults);
  const host = hostWith(fake);
  provideHostServices(root, host);
  workbenchFeatures(root, host.settings, [
    { manifest: backlinks, plugin: backlinksHost },
  ]);
  await root.settled();
  await wait();
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  const [linked] = await tree.roots();
  const [file] = await tree.children(linked!);
  assert.deepEqual(file!.command?.args, [uriOf("P.md")]);
  await fake.commands.get(OPEN_COMMAND)!(...file!.command!.args!);
  assert.deepEqual(opened, [{ uri: uriOf("P.md") }]);
  await root.dispose();
});

test("outgoing links list what the note links to, and unlinked mentions", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new OutgoingLinksTree(vaults);
  await tree.setNote(uriOf("Target.md"));
  assert.deepEqual(await render(tree), [
    ["Links (2)", ["Missing", "Other"]],
    ["Unlinked mentions", []],
  ]);
  await tree.setNote(uriOf("C.md"));
  assert.deepEqual(await render(tree), [
    ["Links (0)", []],
    [
      "Unlinked mentions",
      [
        [
          "Target (2)",
          [
            "Mentions target and the big map, no link.",
            "Mentions target and the big map, no link.",
          ],
        ],
      ],
    ],
  ]);
  await tree.setNote(undefined);
  assert.deepEqual(await tree.roots(), []);
});

test("an outgoing unlinked context line opens the active note at the mention", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new OutgoingLinksTree(vaults);
  await tree.setNote(uriOf("C.md"));
  const roots = await tree.roots();
  const unlinked = roots.find((node) => node.id === "unlinked")!;
  const [file] = await tree.children(unlinked);
  const [line] = await tree.children(file!);
  assert.equal(file!.label, "Target");
  assert.deepEqual(line!.command?.args, [
    uriOf("C.md"),
    notes["C.md"].toLowerCase().indexOf("target"),
  ]);
});

test("a note with a link and a bare mention is listed as linked and as unlinked", async () => {
  const { vaults } = memoryVaults({
    ...notes,
    "E.md": "Plain Target word and also [[Target]].",
  });
  const forward = new OutgoingLinksTree(vaults);
  await forward.setNote(uriOf("E.md"));
  const backlinks = new BacklinksTree(vaults);
  await backlinks.setTarget(uriOf("Target.md"));
  for (const [tree, label] of [
    [forward, "Target"],
    [backlinks, "E"],
  ] as const) {
    const unlinked = (await tree.roots()).find(
      (node) => node.id === "unlinked",
    )!;
    const row = (await tree.children(unlinked)).find(
      (node) => node.label === label,
    )!;
    // The link itself is not a mention.
    assert.equal((await tree.children(row)).length, 1);
  }
});

test("Forward Links refreshes when a file is created, deleted or renamed", async () => {
  const { vaults } = memoryVaults(notes);
  const fake = fakeViews({});
  let lookups = 0;
  const locate = vaults.locate.bind(vaults);
  vaults.locate = (uri) => {
    lookups++;
    return locate(uri);
  };
  const root = createRoot();
  root.provide("vaults", vaults);
  provideHostServices(root, fake.host);
  root.plugin(outgoingLinksHost);
  await root.settled();
  fake.setActive(uriOf("A.md"));
  await wait(400);
  const before = lookups;
  root.emit("vault/changed", "memory:///vault", {
    type: "modify",
    path: "Other.md",
  });
  await wait(400);
  assert.equal(lookups, before);
  root.emit("vault/changed", "memory:///vault", {
    type: "delete",
    path: "Target.md",
  });
  await wait(400);
  assert.equal(lookups, before + 1);
  await root.dispose();
});

test("Backlinks and its count refresh when a file is deleted or renamed, not on a modify alone", async () => {
  const { vaults, index } = memoryVaults(notes);
  const fake = fakeViews({});
  const root = createRoot();
  root.provide("vaults", vaults);
  provideHostServices(root, fake.host);
  root.plugin(backlinksHost);
  await root.settled();
  fake.setActive(uriOf("Target.md"), MARKDOWN_EDITOR.viewType);
  await wait(400);
  const status = fake.statuses.get("vscodian.markdown.backlinks")!;
  assert.equal(status.text, "3 backlinks");

  // The index has lost a linking note, and nothing is parsed after it.
  index.deleteFile("A.md");
  root.emit("vault/changed", "memory:///vault", {
    type: "modify",
    path: "Other.md",
  });
  await wait(400);
  assert.equal(status.text, "3 backlinks");
  root.emit("vault/changed", "memory:///vault", {
    type: "delete",
    path: "A.md",
  });
  await wait(400);
  // B.md's one link is left.
  assert.equal(status.text, "1 backlink");
  await root.dispose();
});

test("outgoing unresolved links create and open the missing note", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new OutgoingLinksTree(vaults);
  await tree.setNote(uriOf("Target.md"));
  const links = (await tree.roots()).find((node) => node.id === "links")!;
  const [missing] = await tree.children(links);
  assert.equal(missing!.label, "Missing");
  assert.deepEqual(missing!.command, {
    id: CREATE_COMMAND,
    args: [uriOf("Target.md"), "Missing"],
  });
});

test("CREATE_COMMAND resolves a new note then opens it", async () => {
  const { vaults, opened } = memoryVaults(notes);
  const fake = fakeViews({ "plugins.outgoingLinks.enabled": true });
  const root = createRoot();
  root.provide("vaults", vaults);
  const host = hostWith(fake);
  const created: string[] = [];
  host.navigation.resolve = async (request) => {
    created.push(`${request.path}@${request.create}`);
    return uriOf("Missing.md");
  };
  provideHostServices(root, host);
  workbenchFeatures(root, host.settings, [
    { manifest: outgoingLinks, plugin: outgoingLinksHost },
  ]);
  await root.settled();
  await wait();
  await fake.commands.get(CREATE_COMMAND)!(uriOf("Target.md"), "Missing");
  assert.deepEqual(created, ["Missing.md@true"]);
  assert.deepEqual(opened, [{ uri: uriOf("Missing.md") }]);
  await root.dispose();
});

async function startBacklinkPlugins(settings: Record<string, unknown>) {
  const { vaults } = memoryVaults(notes);
  const fake = fakeViews(settings);
  const root = createRoot();
  root.provide("vaults", vaults);
  const host = hostWith(fake);
  provideHostServices(root, host);
  workbenchFeatures(root, host.settings, [
    { manifest: backlinks, plugin: backlinksHost },
    { manifest: outgoingLinks, plugin: outgoingLinksHost },
  ]);
  await root.settled();
  await wait();
  return { fake, root };
}

test("Backlinks and Forward Links are on with no setting written, as Obsidian's core plugins are", async () => {
  const { fake, root } = await startBacklinkPlugins({});
  assert.equal(fake.trees.has(backlinksViewId), true);
  assert.equal(fake.trees.has(outgoingLinksViewId), true);
  await root.dispose();
});

test("Backlinks and Forward Links stay off when turned off", async () => {
  const { fake, root } = await startBacklinkPlugins({
    "plugins.backlinks.enabled": false,
    "plugins.outgoingLinks.enabled": false,
  });
  assert.equal(fake.trees.has(backlinksViewId), false);
  assert.equal(fake.trees.has(outgoingLinksViewId), false);
  assert.equal(fake.statuses.has("vscodian.markdown.backlinks"), false);
  await root.dispose();
});

/** Let `host` keep every settings listener; the answer calls them all. */
function settingsListeners(host: ReturnType<typeof hostWith>): () => void {
  const listeners = new Set<() => void>();
  host.settings.onChange = (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return () => listeners.forEach((listener) => listener());
}

test("view plugins follow the active note and their setting, and clean up when turned off", async () => {
  const { vaults, opened } = memoryVaults(notes);
  const fake = fakeViews({
    "plugins.backlinks.enabled": true,
    "plugins.outgoingLinks.enabled": true,
  });
  const root = createRoot();
  root.provide("vaults", vaults);
  const host = hostWith(fake);
  const configure = settingsListeners(host);
  provideHostServices(root, host);
  workbenchFeatures(root, host.settings, [
    { manifest: backlinks, plugin: backlinksHost },
    { manifest: outgoingLinks, plugin: outgoingLinksHost },
  ]);
  await root.settled();
  await wait();
  const status = fake.statuses.get("vscodian.markdown.backlinks")!;
  const view = fake.trees.get(backlinksViewId)!;
  assert.equal(view.message, "Open a note or PDF to see its backlinks.");
  assert.equal(
    fake.trees.get(outgoingLinksViewId)!.message,
    "Open a note to see its forward links.",
  );
  assert.equal(status.text, undefined);

  fake.setActive(uriOf("Target.md"), MARKDOWN_EDITOR.viewType);
  await wait(400);
  assert.equal(view.message, undefined);
  assert.equal(status.text, "3 backlinks");

  // The view shows only beside a VSCodian note, so its count does too.
  fake.setActive(uriOf("Target.md"));
  await wait(400);
  assert.equal(status.text, undefined);
  fake.setActive(uriOf("Target.md"), MARKDOWN_EDITOR.viewType);
  await wait(400);
  assert.equal(status.text, "3 backlinks");

  await fake.commands.get(OPEN_COMMAND)!(uriOf("A.md"), 6);
  assert.deepEqual(opened, [{ uri: uriOf("A.md"), offset: 6 }]);

  fake.settings["plugins.backlinks.enabled"] = false;
  configure();
  await wait();
  await root.settled();
  assert.equal(view.disposed, true);
  assert.equal(status.disposed, true);
  assert.equal(fake.commands.has(OPEN_COMMAND), false);
  assert.equal(fake.trees.get(outgoingLinksViewId)!.disposed, false);

  fake.settings.preset = "minimal";
  configure();
  await wait();
  await root.settled();
  assert.equal(fake.trees.get(outgoingLinksViewId)!.disposed, true);
  await root.dispose();
});

test("unlinked mentions look in notes with a .MD or .markdown extension too", async () => {
  const { vaults } = memoryVaults({
    "Target.md": "",
    "Shout.MD": "Mentions Target here.",
    "Long.markdown": "Another Target mention.",
    "Skip.txt": "Target in a text file.",
    "Home.md": "Atlas and Shout.",
  });
  const backlinksTree = new BacklinksTree(vaults);
  await backlinksTree.setTarget(uriOf("Target.md"));
  const unlinked = (await backlinksTree.roots()).find(
    (node) => node.id === "unlinked",
  )!;
  assert.deepEqual(
    (await backlinksTree.children(unlinked)).map((node) => node.label),
    ["Long", "Shout"],
  );

  const outgoingTree = new OutgoingLinksTree(vaults);
  await outgoingTree.setNote(uriOf("Home.md"));
  const outgoingUnlinked = (await outgoingTree.roots()).find(
    (node) => node.id === "unlinked",
  )!;
  assert.deepEqual(
    (await outgoingTree.children(outgoingUnlinked)).map((node) => node.label),
    ["Shout"],
  );
});

/** A promise settled from outside, to hold a read until the test says so. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

// Refreshes overlap: the view follows a new note while an earlier scan of the
// whole vault is still reading. The earlier scan's lines are for another
// note and must not land under the new one's rows.
test("a slow unlinked-mentions scan for the previous note does not overwrite the new note's lines", async () => {
  const { vaults } = memoryVaults({
    "Target.md": "",
    "Other.md": "",
    "X.md": "Target here.\nOther there.",
  });
  const slow = gate();
  const read = vaults.text.bind(vaults);
  let isFirstRead = true;
  vaults.text = async (uri) => {
    const text = await read(uri);
    if (uri === uriOf("X.md") && isFirstRead) {
      isFirstRead = false;
      await slow.opened;
    }
    return text;
  };
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  const staleScan = tree.children({ id: "unlinked", label: "" });
  await wait();
  // The view moves to Other while that scan is still reading X.
  await tree.setTarget(uriOf("Other.md"));
  const [file] = await tree.children({ id: "unlinked", label: "" });
  assert.equal(file!.id, "unlinked:X.md");
  assert.deepEqual(
    (await tree.children(file!)).map((node) => node.label),
    ["Other there."],
  );
  // The old scan finishes last, with the lines it found for Target.
  slow.open();
  await staleScan;
  assert.deepEqual(
    (await tree.children(file!)).map((node) => node.label),
    ["Other there."],
  );
  assert.deepEqual(
    (await tree.children({ id: "unlinked", label: "" })).map(
      (node) => node.description,
    ),
    ["1"],
  );
});

test("overlapping setTarget calls keep the latest note, whichever lookup answers last", async () => {
  const { vaults } = memoryVaults(notes);
  const slow = gate();
  const locate = vaults.locate.bind(vaults);
  vaults.locate = async (uri) => {
    if (uri === uriOf("Target.md")) {
      await slow.opened;
    }
    return locate(uri);
  };
  const tree = new BacklinksTree(vaults);
  const first = tree.setTarget(uriOf("Target.md"));
  await tree.setTarget(uriOf("Other.md"));
  slow.open();
  await first;
  assert.equal(tree.hasTarget, true);
  // Other.md has two links, both in Target.md; Target.md itself has three.
  assert.equal(tree.linkedCount(), 2);
  const [linked] = await tree.roots();
  assert.equal(linked!.description, "2");
});

test("closing the active note while cached backlink rows are pending drops those rows", async () => {
  const { vaults } = memoryVaults(notes);
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  const [group] = tree.roots();
  const [file] = await tree.children(group!);
  const pending = tree.children(group!);
  await tree.setTarget(undefined);
  assert.deepEqual(await pending, []);
  assert.deepEqual(await tree.children(file!), []);
});

test("unlinked mentions skip a failed read and still list readable notes", async () => {
  const { vaults } = memoryVaults({
    "Target.md": "",
    "Locked.MD": "",
    "Mention.md": "Target",
  });
  const tree = new BacklinksTree({
    ...vaults,
    text: async (uri) => {
      if (uri === uriOf("Locked.MD")) {
        throw new Error("permission denied");
      }
      return vaults.text(uri);
    },
  });
  await tree.setTarget(uriOf("Target.md"));
  const group = (await tree.roots()).find((node) => node.id === "unlinked")!;
  assert.deepEqual(
    (await tree.children(group)).map((node) => node.label),
    ["Mention"],
  );
});

test("Backlinks and Forward Links take a changed sort or context setting at once", async () => {
  const fake = fakeViews({});
  const contexts = new Map<unknown, unknown>();
  fake.host.hostCommands.execute = async (id, key, value) => {
    if (id === "setContext") {
      contexts.set(key, value);
    }
    return undefined;
  };
  const changed = settingsListeners(fake.host);
  const root = createRoot();
  root.provide("vaults", memoryVaults(notes).vaults);
  provideHostServices(root, fake.host);
  root.plugin(backlinksHost);
  root.plugin(outgoingLinksHost);
  await root.settled();
  await wait();
  fake.settings["backlinks.extraContext"] = true;
  fake.settings["outgoingLinks.sortOrder"] = "byModifiedTime";
  changed();
  await wait(400);
  assert.equal(contexts.get("vscodian.markdown.backlinks.extraContext"), true);
  assert.equal(
    contexts.get("vscodian.markdown.outgoingLinks.sortByModifiedTime"),
    true,
  );
  await root.dispose();
});
