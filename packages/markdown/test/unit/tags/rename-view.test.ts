import { provideHostServices } from "../../../src/shared/host";
import type {
  HostDocument,
  PickItem,
  TreeNode,
} from "../../../src/shared/host";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "@workshop/core";
import { metadata } from "../../../src/markdown/metadata";
import {
  MOVE_COMMAND,
  RENAME_COMMAND,
  VIEW_ID,
} from "../../../src/plugins/tags/tree";
import { tagsViewHost } from "../../../src/plugins/tags/view";
import { fakeViews, memoryVaults, uriOf, wait } from "../views/fakes";

interface Note extends HostDocument {
  text: string;
  isDirty: boolean;
  version: number;
  saves: number;
}

interface Options {
  settings?: Record<string, unknown>;
  excluded?: string[];
  readOnly?: string[];
  dirty?: string[];
}

/** The Tags view over in-memory notes that edits and saves reach. */
async function start(
  notes: Record<string, string>,
  { settings, excluded = [], readOnly = [], dirty = [] }: Options = {},
) {
  const fake = fakeViews(settings);
  const { vaults, index, texts } = memoryVaults(notes);
  for (const path of excluded) {
    index.upsertFile({ ...index.file(path)!, excluded: true });
  }
  const documents = new Map<string, Note>(
    Object.entries(notes).map(([path, text]) => {
      const note: Note = {
        id: uriOf(path),
        uri: uriOf(path),
        text,
        version: 1,
        isDirty: dirty.includes(path),
        isUntitled: false,
        eol: text.includes("\r\n") ? "\r\n" : "\n",
        saves: 0,
        tabs: 0,
        getText: () => note.text,
        save: async () => {
          note.saves++;
          note.isDirty = false;
          return true;
        },
      };
      return [path, note];
    }),
  );
  const change = (note: Note, text: string) => {
    const path = [...documents].find(([, other]) => other === note)![0];
    note.text = text;
    note.version++;
    note.isDirty = true;
    texts.set(path, text);
    index.setMetadata(path, metadata(text));
  };
  /** Every edit VS Code was asked to make, by the number of notes in it. */
  const applied: number[] = [];
  const messages: string[] = [];
  const control = { beforeApply: () => true as boolean };
  Object.assign(fake.host.hostDocuments, {
    open: async (uri: string) =>
      [...documents.values()].find((note) => note.uri === uri)!,
    applyAll: async (
      changes: readonly {
        document: HostDocument;
        edits: readonly { from: number; to: number; insert: string }[];
      }[],
    ) => {
      applied.push(changes.length);
      if (!control.beforeApply()) {
        return false;
      }
      for (const { document, edits } of changes) {
        const note = document as Note;
        // Offsets count a line break once, as the editor does.
        let text = note.text.replace(/\r\n/g, "\n");
        for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
          text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
        }
        change(note, text.replace(/\n/g, note.eol));
      }
      return true;
    },
  });
  fake.host.workspace.isWritable = async (uri) =>
    !readOnly.some((path) => uriOf(path) === uri);
  fake.dialogs.inform = (message) => messages.push(message);
  fake.dialogs.error = (message) => messages.push(message);
  const root = createRoot();
  provideHostServices(root, fake.host);
  root.provide("vaults", vaults);
  root.plugin(tagsViewHost);
  await root.settled();
  await wait();
  const view = fake.trees.get(VIEW_ID)!;
  const row = async (tag: string): Promise<TreeNode> => {
    const walk = async (nodes: TreeNode[]): Promise<TreeNode | undefined> => {
      for (const node of nodes) {
        if (node.tooltip === `#${tag}`) {
          return node;
        }
        const found = await walk(await view.source.children(node));
        if (found) {
          return found;
        }
      }
      return undefined;
    };
    const node = await walk(await view.source.roots());
    assert.ok(node, `no row #${tag}`);
    return node;
  };
  const text = (path: string) => documents.get(path)!.text;
  const run = async (command: string, tag: string) => {
    // Showing the view reads the tags again, as a resolved vault does.
    view.show(true);
    await wait();
    return fake.commands.get(command)!(await row(tag));
  };
  /** Answers the next name prompt, and records what it showed. */
  const prompts: { value: string; problem: string | undefined }[] = [];
  const typeName = (typed: string) => {
    fake.dialogs.input = async ({ value, validate }) => {
      const problem = validate(typed);
      prompts.push({ value, problem });
      return problem === undefined ? typed : undefined;
    };
  };
  /** What the "Move to…" list shows for `query`, and picks `choice`. */
  const shown: string[][] = [];
  const pickParent = (query: string, choice: number) => {
    fake.dialogs.pick = async <T>(options: {
      items(query: string): readonly PickItem<T>[];
    }) => {
      const items = options.items(query);
      shown.push(items.map((item) => item.label));
      const item = items[choice];
      return { ...(item && { item }), query };
    };
  };
  /**
   * F2 as VS Code runs it: a key's `args` become the command's argument, and
   * `$focusedTreeItem` in them the row the arrow keys are on. Without `args`
   * the command gets nothing.
   */
  const pressF2 = (focused?: TreeNode) => {
    const { contributes } = JSON.parse(
      readFileSync(
        new URL("../../../../../package.json", import.meta.url),
        "utf8",
      ),
    ) as {
      contributes: {
        keybindings: {
          command: string;
          key: string;
          args?: { $treeViewId?: string; $focusedTreeItem?: boolean };
        }[];
      };
    };
    const binding = contributes.keybindings.find(
      (item) => item.command === RENAME_COMMAND && item.key === "f2",
    )!;
    const { $treeViewId, $focusedTreeItem } = binding.args ?? {};
    const command = fake.commands.get(RENAME_COMMAND)!;
    return $treeViewId === VIEW_ID && $focusedTreeItem
      ? command(focused)
      : command();
  };
  return {
    root,
    pressF2,
    index,
    vault: vaults.all()[0]!,
    fake,
    view,
    documents,
    applied,
    messages,
    control,
    change,
    row,
    text,
    run,
    typeName,
    prompts,
    pickParent,
    shown,
  };
}

test("Rename… rewrites the tag and those below it in every note, in one edit", async () => {
  const app = await start(
    {
      "A.md": "#proj/old and #Proj/old/x",
      "B.md": "---\ntags: [proj/old]\n---\n#proj/older",
      "Hidden.md": "#proj/old",
      "Draft.md": "#proj/old\r\nmore\r\n",
      "C.md": "none",
    },
    { excluded: ["Hidden.md"], dirty: ["Draft.md"] },
  );
  app.typeName("new");
  await app.run(RENAME_COMMAND, "proj/old");

  assert.deepEqual(app.prompts, [{ value: "old", problem: undefined }]);
  assert.equal(app.text("A.md"), "#proj/new and #proj/new/x");
  assert.equal(app.text("B.md"), "---\ntags: [proj/new]\n---\n#proj/older");
  assert.equal(app.text("Draft.md"), "#proj/new\r\nmore\r\n");
  assert.equal(app.text("Hidden.md"), "#proj/old", "excluded");
  assert.deepEqual(app.applied, [3], "one edit, so one undo");
  // A note with unsaved typing is left for its writer to save.
  assert.deepEqual(
    ["A.md", "B.md", "Draft.md", "C.md"].map(
      (path) => app.documents.get(path)!.saves,
    ),
    [1, 1, 0, 0],
  );
  assert.deepEqual(app.messages, [
    "#proj/old → #proj/new. Renamed in 3 notes · 1 nested tag",
  ]);
  await app.root.dispose();
});

test("the name is checked as it is typed, and no change does nothing", async () => {
  const app = await start({ "A.md": "#a/b" });
  for (const [typed, problem] of [
    ["b c", "Invalid tag name"],
    ["#", "Invalid tag name"],
    ["b/c", "A tag can't be moved inside itself."],
    ["", undefined],
    ["b", undefined],
  ] as const) {
    app.typeName(typed);
    await app.run(RENAME_COMMAND, "a/b");
    assert.equal(app.prompts.at(-1)!.problem, problem, typed);
  }
  assert.deepEqual(app.applied, []);
  assert.deepEqual(app.messages, []);
  await app.root.dispose();
});

test("F2 renames the row the arrow keys are on, not the one selected before", async () => {
  const app = await start({ "A.md": "#alpha #beta" });
  app.typeName("gamma");
  // Clicked, then Down: VS Code moves the focus and leaves the selection.
  app.view.selected = await app.row("alpha");
  await app.pressF2(await app.row("beta"));
  assert.equal(app.prompts[0]!.value, "beta");
  assert.equal(app.text("A.md"), "#alpha #gamma");
  await app.root.dispose();
});

test("in the flat list the whole name is typed; with no row focused F2 takes the selected one", async () => {
  const app = await start(
    { "A.md": "#a/b" },
    { settings: { "tags.viewNested": false } },
  );
  app.typeName("c");
  // As a rename leaves the view: the renamed row selected, none focused.
  app.view.selected = await app.row("a/b");
  await app.pressF2();
  assert.equal(app.prompts[0]!.value, "a/b");
  assert.equal(app.text("A.md"), "#c");
  await app.root.dispose();
});

test("a rename onto an existing tag asks before merging", async () => {
  const app = await start({
    "A.md": "#old #old/x",
    "B.md": "#New #new/X",
    "C.md": "#old",
  });
  const asked: [string, readonly string[], string | undefined][] = [];
  let answer: string | undefined = undefined;
  app.fake.dialogs.ask = async (message, actions, detail) => {
    asked.push([message, actions, detail]);
    return answer;
  };
  app.typeName("new");
  await app.run(RENAME_COMMAND, "old");
  assert.deepEqual(asked, [
    [
      "Merge tags",
      ["Merge"],
      [
        "#New already exists. #old will be merged into it.",
        "These nested tags will also be merged:",
        "#old/x → #new/X",
        "2 notes will change.",
      ].join("\n"),
    ],
  ]);
  assert.deepEqual(app.applied, [], "cancelled: nothing changes");

  answer = "Merge";
  await app.run(RENAME_COMMAND, "old");
  assert.equal(app.text("A.md"), "#new #new/x");
  assert.equal(app.text("B.md"), "#New #new/X", "the target keeps its own");
  assert.deepEqual(app.messages, [
    "#old → #new. Merged in 2 notes · 1 nested tag",
  ]);
  await app.root.dispose();
});

test("notes that cannot be changed are named, and the others are changed", async () => {
  const app = await start(
    {
      "Locked.md": "#a",
      "Anchored.md": "---\ntags: &t [a]\nalso: *t\n---\n#a",
      "Good.md": "#a",
    },
    { readOnly: ["Locked.md"] },
  );
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.equal(app.text("Good.md"), "#z");
  assert.equal(app.text("Locked.md"), "#a");
  assert.equal(
    app.text("Anchored.md"),
    "---\ntags: &t [a]\nalso: *t\n---\n#a",
    "left whole",
  );
  assert.deepEqual(app.messages, [
    "#a → #z. Renamed in 1 note",
    "Couldn't change 2 notes: Anchored.md, Locked.md",
  ]);
  await app.root.dispose();
});

test("a note that changes meanwhile is read again, not overwritten", async () => {
  const app = await start({ "A.md": "#a", "B.md": "#a" });
  let attempts = 0;
  app.control.beforeApply = () => {
    if (attempts++ > 0) {
      return true;
    }
    app.change(app.documents.get("A.md")!, "typed #a");
    return false;
  };
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.equal(app.text("A.md"), "typed #z");
  assert.equal(app.text("B.md"), "#z");
  assert.deepEqual(app.applied, [2, 2]);
  await app.root.dispose();
});

test("a note that keeps changing is skipped and named after three tries", async () => {
  const app = await start({ "A.md": "#a", "B.md": "#a" });
  const busy = app.documents.get("A.md")!;
  app.control.beforeApply = () => {
    if (app.applied.at(-1) === 1) {
      return true;
    }
    app.change(busy, `${busy.text}.`);
    return false;
  };
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.equal(app.text("A.md"), "#a...");
  assert.equal(app.text("B.md"), "#z");
  assert.deepEqual(app.applied, [2, 2, 2, 1]);
  assert.deepEqual(app.messages, [
    "#a → #z. Renamed in 1 note",
    "Couldn't change 1 note: A.md",
  ]);
  await app.root.dispose();
});

test("a tag typed a moment ago is read before the notes are chosen", async () => {
  const app = await start({ "A.md": "#a", "B.md": "none" });
  let isTyped = false;
  app.vault.settled = async (edits) => {
    if (edits && !isTyped) {
      isTyped = true;
      app.change(app.documents.get("B.md")!, "typed #a");
    }
  };
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.equal(app.text("B.md"), "typed #z");
  await app.root.dispose();
});

test("a note the index has not parsed is read and renamed too", async () => {
  const app = await start({ "A.md": "#a", "Late.md": "#a" });
  app.index.setMetadata("Late.md", undefined);
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.equal(app.text("Late.md"), "#z");
  await app.root.dispose();
});

test("Move to… offers the top level and the other tags, and a typed parent", async () => {
  const app = await start({ "A.md": "#a/b/c #d #d #e #a" });
  app.pickParent("", 0);
  await app.run(MOVE_COMMAND, "a/b");
  assert.deepEqual(app.shown.at(-1), ["Top level", "#d", "#e"]);
  assert.equal(app.text("A.md"), "#b/c #d #d #e #a");

  app.pickParent("new/", 0);
  await app.run(MOVE_COMMAND, "b");
  assert.deepEqual(app.shown.at(-1), ["#new"]);
  assert.equal(app.text("A.md"), "#new/b/c #d #d #e #a");

  app.pickParent("zzz zzz", 0);
  await app.run(MOVE_COMMAND, "d");
  assert.equal(app.messages.at(-1), "Invalid tag name");

  // Its own child gets no row: a move there would do nothing.
  app.pickParent("e/x", 0);
  await app.run(MOVE_COMMAND, "e");
  assert.deepEqual(app.shown.at(-1), ["No matching tags."]);
  assert.equal(app.text("A.md"), "#new/b/c #d #d #e #a");
  await app.root.dispose();
});

test("a second rename is refused while one is being applied", async () => {
  const app = await start({ "A.md": "#a #b" });
  app.typeName("z");
  let second: unknown;
  app.view.show(true);
  await wait();
  const other = await app.row("b");
  app.control.beforeApply = () => {
    app.control.beforeApply = () => true;
    second = app.fake.commands.get(RENAME_COMMAND)!(other);
    return true;
  };
  await app.run(RENAME_COMMAND, "a");
  await second;
  assert.equal(app.text("A.md"), "#z #b");
  assert.ok(app.messages.includes("A tag is already being renamed."));
  await app.root.dispose();
});

test("20 notes or more show progress, and Cancel before the write changes nothing", async () => {
  const notes = Object.fromEntries(
    Array.from({ length: 20 }, (_, index) => [`N${index}.md`, "#a"]),
  );
  const app = await start(notes);
  const reports: string[] = [];
  let isCancelled = true;
  app.fake.host.dialogs.progress = async (_title, run) =>
    run(
      (message) => reports.push(message),
      () => isCancelled,
    );
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.deepEqual(app.applied, []);
  assert.deepEqual(app.messages, []);

  isCancelled = false;
  await app.run(RENAME_COMMAND, "a");
  assert.equal(reports[0], "Reading notes: 1/20");
  assert.equal(reports.at(-1), "Saving notes: 20/20");
  assert.deepEqual(app.messages, ["#a → #z. Renamed in 20 notes"]);
  await app.root.dispose();
});

test("an edit VS Code refuses for another reason is reported", async () => {
  const app = await start({ "A.md": "#a" });
  app.control.beforeApply = () => false;
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.deepEqual(app.messages, ["Couldn't change 1 note: A.md"]);
  await app.root.dispose();
});

test("a row dropped on a tag moves below it, on the empty area to the top", async () => {
  const app = await start({ "A.md": "#a/b/c #d #e/2024 #a" });
  const drop = async (dragged: string, target?: string) => {
    app.view.show(true);
    await wait();
    await app.view.source.drop!(
      await app.row(dragged),
      target === undefined ? undefined : await app.row(target),
    );
  };
  // Onto itself, a descendant, its parent, or the top from the top: nothing.
  await drop("a/b", "a/b");
  await drop("a/b", "a/b/c");
  await drop("a/b", "a");
  await drop("d");
  assert.deepEqual(app.applied, []);
  assert.deepEqual(app.messages, []);

  await drop("a/b", "d");
  assert.equal(app.text("A.md"), "#d/b/c #d #e/2024 #a");
  await drop("d/b");
  assert.equal(app.text("A.md"), "#b/c #d #e/2024 #a");

  // `2024` alone is no tag.
  await drop("e/2024");
  assert.equal(app.messages.at(-1), "Invalid tag name");
  assert.equal(app.text("A.md"), "#b/c #d #e/2024 #a");
  await app.root.dispose();
});

test("after a rename, rows stay collapsed and the renamed tag is revealed", async () => {
  const app = await start({ "A.md": "#a/x/1 #b/y #c/d" });
  app.view.toggle!(await app.row("a"), false);
  app.view.toggle!(await app.row("a/x"), false);
  app.view.toggle!(await app.row("b"), false);
  app.view.toggle!(await app.row("c"), false);
  app.view.toggle!(await app.row("c"), true);
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  const revealed = app.view.revealed!.at(-1)!;
  assert.equal(revealed.tooltip, "#z");
  assert.equal(revealed.expanded, false);
  assert.equal((await app.row("z/x")).expanded, false);
  assert.equal((await app.row("c")).expanded, true);

  // A merge target keeps its own state.
  app.fake.dialogs.ask = async () => "Merge";
  app.typeName("b");
  await app.run(RENAME_COMMAND, "c");
  assert.equal((await app.row("b")).expanded, false);

  // Revealing a nested row needs its parents.
  app.typeName("w");
  await app.run(RENAME_COMMAND, "z/x/1");
  const nested = app.view.revealed!.at(-1)!;
  assert.equal(nested.tooltip, "#z/x/w");
  assert.equal(app.view.source.parent!(nested)!.tooltip, "#z/x");
  await app.root.dispose();
});

test("a trailing slash is no tag below: not listed, counted or merged", async () => {
  const app = await start({ "A.md": "x #a/ y", "B.md": "#z/" });
  app.view.show(true);
  await wait();
  assert.deepEqual(
    (await app.view.source.roots()).map((node) => node.tooltip),
    ["#a", "#z"],
  );
  assert.equal((await app.row("a")).expanded, undefined, "nothing below");
  // Only the list is looked at: there is no row 9 to pick.
  app.pickParent("", 9);
  await app.run(MOVE_COMMAND, "z");
  assert.deepEqual(app.shown.at(-1), ["#a"]);

  const asked: (string | undefined)[] = [];
  app.fake.dialogs.ask = async (_message, _actions, detail) => {
    asked.push(detail);
    return undefined;
  };
  app.typeName("z");
  await app.run(RENAME_COMMAND, "a");
  assert.equal(
    asked.at(-1),
    "#z already exists. #a will be merged into it.\n1 note will change.",
  );
  app.fake.dialogs.ask = async () => undefined;
  app.typeName("y");
  await app.run(RENAME_COMMAND, "a");
  assert.equal(app.text("A.md"), "x #y/ y", "the body keeps its slash");
  assert.equal(app.messages.at(-1), "#a → #y. Renamed in 1 note");
  await app.root.dispose();
});

test("a property item below the tag is renamed, though no body tag could be it", async () => {
  const app = await start({
    "A.md": "---\ntags: [proj, proj/v1.2]\n---\n",
    "B.md": "---\ntags: proj/v1.2\n---\n",
    "C.md": "---\ntags: [projx.y]\n---\n",
  });
  app.typeName("work");
  await app.run(RENAME_COMMAND, "proj");
  assert.equal(app.text("A.md"), "---\ntags: [work, work/v1.2]\n---\n");
  assert.equal(app.text("B.md"), "---\ntags: work/v1.2\n---\n");
  assert.equal(app.text("C.md"), "---\ntags: [projx.y]\n---\n");
  assert.deepEqual(app.messages, [
    "#proj → #work. Renamed in 2 notes · 1 nested tag",
  ]);
  await app.root.dispose();
});
