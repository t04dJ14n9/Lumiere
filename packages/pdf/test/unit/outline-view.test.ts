import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as l10n from "@workshop/l10n";
import type { OutlineItem } from "../../src/shared/messages";
import {
  findActiveOutlineItem,
  flattenOutlineForPicker,
  followPosition,
} from "../../src/shared/outline";
import { OUTLINE_COMMAND_IDS } from "../../src/shared/command-ids";
import {
  Disposable,
  EventEmitter,
  TreeItem,
  TreeItemCollapsibleState,
} from "./support/fake-vscode";
import { pdfContributes } from "./support/manifest";
import { OutlineHubImpl } from "../../../../src/outline/hub";

const SETTING = "vscodian.pdf.outline.followCursor";
const CONTEXT = "vscodian.pdf.outlineFollowCursor";
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const heading = (
  title: string,
  page: number,
  children: OutlineItem[] = [],
  top = 0,
): OutlineItem => ({ title, page, top, children });

interface Panel {
  outline: OutlineItem[] | undefined;
  view: { page: number; readingPage: number; top: number } | undefined;
  goTo(location: { page: number }, top?: number): void;
}
interface Provider {
  nodes: OutlineItem[];
  getChildren(item?: OutlineItem): OutlineItem[];
  getParent(item: OutlineItem): OutlineItem | undefined;
  toNode(item: OutlineItem): {
    id: string;
    expanded?: boolean;
    command?: { id: string; args?: unknown[] };
  };
}
interface Reveal {
  item: OutlineItem;
  options: { expand: boolean; select: boolean; focus: boolean };
}
const COLLAPSE_ALL =
  "workbench.actions.treeView.vscodian.pdf.outline.collapseAll";

function harness(enabled = false, visible = true) {
  let active: Panel | undefined;
  let saved = enabled;
  let provider!: Provider;
  const refreshed = new EventEmitter<void>();
  let hold: (() => Promise<void>) | undefined;
  const panelsChanged = new EventEmitter<void>();
  const visibilityChanged = new EventEmitter<void>();
  const configurationChanged = new EventEmitter<{
    affectsConfiguration(key: string): boolean;
  }>();
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const contexts = new Map<string, unknown>();
  const reveals: Reveal[] = [];
  const warnings: string[] = [];
  const writes: { key: string; value: boolean }[] = [];
  const executed: string[] = [];
  const navigations: { panel: Panel; page: number; top: number | undefined }[] =
    [];
  const picks: unknown[] = [];
  let pickResult: unknown = undefined;
  let holdPick = false;
  let releasePick: ((forced?: unknown) => void) | undefined;
  let livePicker:
    | {
        placeholder: string;
        busy: boolean;
        items: { label: string }[];
      }
    | undefined;
  // The Outline view as the hub hands it to the PDF side: rows are nodes, and
  // a node reveals the bookmark it names.
  // The hub names a row by its side, so the bookmark's own id is the rest.
  const itemOf = (node: { id: string }) =>
    provider.nodes.find(
      (item) => `pdf:${provider.toNode(item).id}` === node.id,
    );
  const view = {
    visible,
    onVisibilityChanged: (listener: (visible: boolean) => void) => {
      const subscription = visibilityChanged.event(() =>
        listener(view.visible),
      );
      return () => subscription.dispose();
    },
    reveal: async (node: { id: string }, options: Reveal["options"]) => {
      const item = itemOf(node)!;
      // Exercise the ancestry VS Code needs to reveal hidden descendants.
      let parent = provider.getParent(item);
      while (parent) {
        parent = provider.getParent(parent);
      }
      reveals.push({ item, options: { ...options } });
      await hold?.();
    },
    collapseAll: async () => {
      executed.push(COLLAPSE_ALL);
    },
    refresh: () => refreshed.fire(),
    setMessage() {},
    dispose() {},
  };
  // The real hub over the fake native view: the PDF side is in front while its panel is active.
  const realHub = new OutlineHubImpl({
    viewId: "vscodian.markdown.outline",
    createTree: () => view as never,
    activeSide: () => (active ? "pdf" : undefined),
    onDidChangeActiveSide: (listener) => {
      const subscription = panelsChanged.event(() => listener());
      return () => subscription.dispose();
    },
    setSideContext: () => {},
    waitingMessage: () => "Open a note or PDF in VSCodian to see its outline.",
    execute: async (command) => {
      executed.push(command);
    },
  });
  const hub = {
    attach: (side: "markdown" | "pdf", source: unknown) => {
      provider = source as Provider;
      return realHub.attach(side, source as never);
    },
    get shown() {
      return realHub.shown;
    },
    toggle: () => realHub.toggle(),
  };
  const api = {
    Disposable,
    EventEmitter,
    TreeItem,
    TreeItemCollapsibleState,
    window: {
      createQuickPick: <T extends { label: string }>() => {
        const accept: Array<() => void> = [];
        const hide: Array<() => void> = [];
        let finished = false;
        const finish = (accepted: boolean) => {
          if (finished) {
            return;
          }
          finished = true;
          if (accepted) {
            for (const listener of accept) {
              listener();
            }
          } else {
            for (const listener of hide) {
              listener();
            }
          }
        };
        const picker = {
          title: "",
          placeholder: "",
          busy: false,
          items: [] as T[],
          matchOnDescription: false,
          matchOnDetail: false,
          selectedItems: [] as T[],
          onDidAccept: (listener: () => void) => {
            accept.push(listener);
            return new Disposable(() => {});
          },
          onDidHide: (listener: () => void) => {
            hide.push(listener);
            return new Disposable(() => {});
          },
          show: () => {
            livePicker = picker;
            picks.push({
              items: picker.items,
              options: { placeHolder: picker.placeholder },
            });
            const complete = (forced?: unknown) => {
              if (forced) {
                picker.selectedItems = [forced as T];
                finish(true);
                return;
              }
              if (pickResult === undefined) {
                finish(false);
                return;
              }
              const wanted = pickResult as { label?: string };
              const match =
                typeof wanted?.label === "string"
                  ? picker.items.find((item) => item.label === wanted.label)
                  : undefined;
              picker.selectedItems = match ? [match] : [];
              finish(Boolean(match));
            };
            if (holdPick) {
              releasePick = complete;
            } else {
              queueMicrotask(() => complete());
            }
          },
          hide: () => finish(false),
          dispose: () => {
            livePicker = undefined;
          },
        };
        return picker;
      },
    },
    workspace: {
      getConfiguration: () => ({ get: () => saved }),
      onDidChangeConfiguration: configurationChanged.event,
    },
    commands: {
      registerCommand: (
        id: string,
        callback: (...args: unknown[]) => unknown,
      ) => {
        commands.set(id, callback);
        return new Disposable(() => {
          commands.delete(id);
        });
      },
      executeCommand: async (id: string, key?: string, value?: unknown) => {
        if (id === "setContext") {
          contexts.set(String(key), value);
          return;
        }
        executed.push(id);
      },
    },
  };
  const modules: Record<string, unknown> = {
    vscode: api,
    "@workshop/l10n": l10n,
    "../../../shared/outline": {
      findActiveOutlineItem,
      flattenOutlineForPicker,
      followPosition,
    },
    "../../../shared/command-ids": { OUTLINE_COMMAND_IDS },
  };
  const settings = {
    update: async (key: string, value: boolean) => {
      writes.push({ key, value });
      saved = value;
      configurationChanged.fire({
        affectsConfiguration: (candidate) => candidate === key,
      });
    },
  };
  /** Transpile and run one of the outline's modules against `modules`. */
  const load = (file: string) => {
    const source = readFileSync(
      new URL(
        `../../src/extension/plugins/pdfOutline/${file}`,
        import.meta.url,
      ),
      "utf8",
    );
    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const module = { exports: {} as Record<string, unknown> };
    const evaluate = runInNewContext(
      `(function(require,module,exports){${output}\n})`,
    ) as (
      require: (name: string) => unknown,
      module: unknown,
      exports: unknown,
    ) => void;
    evaluate(
      (name) => {
        assert.ok(name in modules, name);
        return modules[name];
      },
      module,
      module.exports,
    );
    return module.exports;
  };
  modules["./outline-follower"] = load("outline-follower.ts");
  const module = {
    exports: load("outline-view.ts") as {
      registerOutlineView(
        panels: unknown,
        settings: unknown,
        log: unknown,
        hub: unknown,
      ): Disposable;
    },
  };
  const panels = {
    get active() {
      return active;
    },
    onDidChange: panelsChanged.event,
  };
  let registration: Disposable | undefined;
  return {
    view,
    reveals,
    /** The bookmarks follow selected, in order (not the branches it opened). */
    selected: () =>
      reveals
        .filter((reveal) => reveal.options.select)
        .map((reveal) => reveal.item),
    executed,
    contexts,
    warnings,
    writes,
    navigations,
    picks,
    get livePicker() {
      return livePicker;
    },
    setPick(value: unknown) {
      pickResult = value;
    },
    holdPick(value = true) {
      holdPick = value;
    },
    releasePick(forced?: unknown) {
      const release = releasePick;
      releasePick = undefined;
      holdPick = false;
      release?.(forced);
    },
    get provider() {
      return provider;
    },
    get collapseAll() {
      return true;
    },
    onRefresh: (listener: () => void) => refreshed.event(listener),
    get saved() {
      return saved;
    },
    panel(outline: OutlineItem[], page = 1, top = 0): Panel {
      const panel: Panel = {
        outline,
        view: { page, readingPage: page, top },
        goTo: ({ page }, top) => {
          navigations.push({ panel, page, top });
        },
      };
      return panel;
    },
    activate(panel?: Panel) {
      active = panel;
      panelsChanged.fire();
    },
    changed() {
      panelsChanged.fire();
    },
    visibility(value: boolean) {
      view.visible = value;
      visibilityChanged.fire();
    },
    setting(value: boolean, key = SETTING) {
      saved = value;
      configurationChanged.fire({
        affectsConfiguration: (candidate) => candidate === key,
      });
    },
    hold(callback?: () => Promise<void>) {
      hold = callback;
    },
    command(id: string, ...args: unknown[]) {
      const command = commands.get(`vscodian.pdf.${id}`);
      assert.ok(command, id);
      return command(...args);
    },
    start() {
      registration = module.exports.registerOutlineView(
        panels,
        settings,
        { warn: (message: string) => warnings.push(message) },
        hub,
      );
    },
    dispose() {
      registration?.dispose();
    },
  };
}

test("opening a PDF, hiding its outline and leaving the PDF never switches the side bar", async (t) => {
  const h = harness(true);
  t.after(() => h.dispose());
  h.start();
  h.activate(h.panel([heading("Chapter", 1)]));
  await tick();
  h.visibility(false);
  h.activate(undefined);
  h.visibility(true);
  await tick();
  assert.deepEqual(h.executed, []);
  assert.equal(h.provider.getChildren().length, 0);
});

test("with follow turned off, its commands save the setting and update the context and selection", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const child = heading("Child", 2);
  h.activate(h.panel([heading("Chapter", 1, [child])], 2));
  h.start();
  assert.equal(h.collapseAll, true);
  assert.equal(h.contexts.get(CONTEXT), false);
  assert.equal(h.reveals.length, 0);
  await h.command("enableOutlineFollowCursor");
  await tick();
  assert.equal(h.saved, true);
  assert.equal(h.contexts.get(CONTEXT), true);
  assert.equal(h.reveals.at(-1)?.item, child);
  assert.deepEqual(
    h.selected(),
    [child],
    "the command and configuration event select only once",
  );
  assert.deepEqual(h.reveals.at(-1)?.options, {
    select: true,
    focus: false,
    expand: false,
  });
  await h.command("disableOutlineFollowCursor");
  const count = h.reveals.length;
  h.changed();
  await tick();
  assert.equal(h.contexts.get(CONTEXT), false);
  assert.equal(h.reveals.length, count);
  assert.deepEqual(h.writes, [
    { key: SETTING, value: true },
    { key: SETTING, value: false },
  ]);
  h.dispose();
  h.start();
  await tick();
  assert.equal(h.contexts.get(CONTEXT), false);
});

test("persisted follow selects nested headings on page and offset changes without rebuilding the tree", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const child = heading("Child", 2);
  const lower = heading("Lower heading", 2, [], 300);
  const root = heading("Root", 1, [child, lower]);
  const panel = h.panel([root]);
  h.activate(panel);
  h.start();
  await tick();
  let refreshes = 0;
  t.after(() => subscription.dispose());
  const subscription = h.onRefresh(() => {
    refreshes++;
  });
  panel.view = { page: 2, readingPage: 2, top: 0 };
  h.changed();
  await tick();
  panel.view.top = 300;
  h.changed();
  await tick();
  h.changed();
  await tick();
  assert.deepEqual(h.selected(), [root, child, lower]);
  assert.equal(
    refreshes,
    0,
    "ordinary viewer state changes preserve expansion",
  );
  assert.equal(h.provider.getParent(lower), root);
  assert.equal(h.provider.getParent(root), undefined);
  assert.equal(h.navigations.length, 0, "revealing does not navigate");
});

test("the current page never uses a vertical offset belonging to an earlier reading page", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const start = heading("Start", 2);
  const lower = heading("Lower", 2, [], 300);
  const panel = h.panel([start, lower], 2, 500);
  panel.view!.readingPage = 1;
  h.activate(panel);
  h.start();
  await tick();
  assert.equal(h.reveals.at(-1)?.item, start);
});

test("follow does not open hidden views; visibility and external configuration changes resync it", async (t) => {
  const h = harness(true, false);
  t.after(h.dispose);
  const item = heading("Chapter", 1);
  h.activate(h.panel([item]));
  h.start();
  await tick();
  assert.equal(h.reveals.length, 0);
  h.visibility(true);
  await tick();
  assert.equal(h.reveals.at(-1)?.item, item);
  h.setting(false);
  h.visibility(false);
  h.visibility(true);
  await tick();
  assert.equal(h.reveals.length, 1);
  h.setting(true);
  await tick();
  assert.equal(h.reveals.length, 2);
  assert.equal(h.contexts.get(CONTEXT), true);
});

test("follow stops revealing once the outline is hidden mid-accordion, and selects the position when shown again", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const child = heading("Child", 2);
  const parent = heading("Parent", 1, [child]);
  h.activate(h.panel([parent], 2));
  // The side bar closes while VS Code is still revealing the first branch.
  h.hold(async () => {
    h.visibility(false);
  });
  h.start();
  await tick();
  assert.deepEqual(
    h.reveals.map((reveal) => reveal.item),
    [parent],
  );
  h.hold();
  h.visibility(true);
  await tick();
  assert.equal(h.selected().at(-1), child);
});

test("away and back through the one Outline: a note in front reveals none of the PDF's rows, and the bookmark is selected again on return", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const child = heading("Child", 2);
  const parent = heading("Parent", 1, [child]);
  const panel = h.panel([parent], 2);
  h.activate(panel);
  h.start();
  await tick();
  assert.equal(h.selected().at(-1), child);
  const revealedBeforeAway = h.reveals.length;
  // A note comes to the front: the PDF is no longer the side in front.
  h.activate(undefined);
  await tick();
  assert.equal(h.reveals.length, revealedBeforeAway);
  // The PDF comes back: its bookmark is selected again, with its path open.
  h.activate(panel);
  await tick();
  assert.equal(h.selected().at(-1), child);
});

test("another PDF's rows have their own ids, so VS Code does not carry the first PDF's open rows over", async (t) => {
  const h = harness(false);
  t.after(h.dispose);
  const first = heading("First", 1, [heading("Sub", 1)]);
  const second = heading("Second", 1, [heading("Sub", 1)]);
  h.activate(h.panel([first], 1));
  h.start();
  await tick();
  const firstId = h.provider.toNode(first).id;
  h.activate(h.panel([second], 1));
  h.changed();
  await tick();
  assert.notEqual(h.provider.toNode(second).id, firstId);
});

test("panel switches, a late outline and reloads rebuild parent lookup and follow the active panel", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const first = heading("First panel", 1);
  const second = heading("Second panel", 1);
  const panel = h.panel([first]);
  h.activate(panel);
  h.start();
  await tick();
  const other = h.panel([]);
  other.outline = undefined;
  h.activate(other);
  await tick();
  other.outline = [second];
  h.changed();
  await tick();
  h.activate(panel);
  await tick();
  const rebuilt = heading("Rebuilt", 1);
  panel.outline = [rebuilt];
  h.changed();
  await tick();
  h.activate();
  await tick();
  assert.deepEqual(
    h.reveals.map((reveal) => reveal.item),
    [first, second, first, rebuilt],
  );
  assert.equal(h.provider.getChildren().length, 0);
  assert.equal(h.provider.getParent(first), undefined);
  assert.deepEqual(h.warnings, []);
});

test("page and panel changes during an asynchronous reveal finish with the newest item", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const first = heading("First", 1);
  const second = heading("Second", 2);
  const latest = heading("Other panel", 4);
  const panel = h.panel([first, second]);
  h.activate(panel);
  let release!: () => void;
  h.hold(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  h.start();
  panel.view!.page = 2;
  h.changed();
  h.activate(h.panel([latest], 4));
  h.hold();
  release();
  await tick();
  assert.deepEqual(h.selected(), [first, latest]);
});

test("Expand All reveals every bookmark with children beyond the API depth limit, without selecting or focusing", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const leaf = heading("Leaf", 5);
  const root = heading("Root", 1, [
    heading("Two", 2, [heading("Three", 3, [heading("Four", 4, [leaf])])]),
    heading("Side leaf", 2),
  ]);
  h.activate(h.panel([root, heading("Lone leaf", 6)]));
  h.start();
  await h.command("expandOutline");
  assert.deepEqual(
    h.reveals.map((reveal) => reveal.item.title),
    ["Root", "Two", "Three", "Four"],
  );
  for (const reveal of h.reveals) {
    assert.deepEqual(reveal.options, {
      expand: true,
      select: false,
      focus: false,
    });
  }
});

test("Expand All stops if the active panel switches while a reveal is pending", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const first = heading("First", 1, [heading("Child", 2)]);
  h.activate(h.panel([first]));
  h.start();
  let release!: () => void;
  h.hold(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const expanding = h.command("expandOutline");
  h.activate(h.panel([heading("Other panel", 1)]));
  h.hold();
  release();
  await expanding;
  assert.deepEqual(
    h.reveals.map((reveal) => reveal.item),
    [first],
  );
});

test("Expand All stops revealing once the outline is hidden", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const root = heading("Root", 1, [heading("Two", 2, [heading("Three", 3)])]);
  h.activate(h.panel([root]));
  h.start();
  h.hold(async () => {
    h.view.visible = false;
  });
  await h.command("expandOutline");
  assert.deepEqual(
    h.reveals.map((reveal) => reveal.item.title),
    ["Root"],
  );
});

test("a failed reveal is logged and a later viewer change can retry following", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const item = heading("Heading", 1);
  h.activate(h.panel([item]));
  h.hold(async () => {
    throw new Error("Tree unavailable");
  });
  h.start();
  await tick();
  assert.match(h.warnings[0]!, /Tree unavailable/u);
  h.hold();
  h.changed();
  await tick();
  assert.equal(h.reveals.at(-1)?.item, item);
  assert.equal(h.reveals.length, 2);
});

test("clicking an outline item still navigates to its page and offset", (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const item = heading("Heading", 3, [], 120);
  const panel = h.panel([item], 3);
  h.activate(panel);
  h.start();
  const command = h.provider.toNode(item).command!;
  h.command(command.id.replace("vscodian.pdf.", ""), ...command.args!);
  assert.deepEqual(h.navigations, [{ panel, page: 3, top: 120 }]);
});

test("Go to Outline Item without a page opens a Quick Pick and navigates to the choice", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const child = heading("Child", 2, [], 50);
  const panel = h.panel([heading("Chapter", 1, [child])]);
  h.activate(panel);
  h.start();
  h.setPick({ label: "Child" });
  await h.command("goToOutlineItem");
  assert.equal(h.picks.length, 1);
  const shown = h.picks[0] as {
    items: { label: string; description: string; detail?: string }[];
    options: { placeHolder?: string };
  };
  assert.deepEqual(
    shown.items.map((item) => [item.label, item.description, item.detail]),
    [
      ["Chapter", "p.1", undefined],
      ["Child", "p.2", "Chapter"],
    ],
  );
  assert.equal(shown.options.placeHolder, "Go to outline item…");
  assert.deepEqual(h.navigations, [{ panel, page: 2, top: 50 }]);
});

test("Go to Outline Item with an empty outline shows a placeholder and does not navigate", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const panel = h.panel([]);
  h.activate(panel);
  h.start();
  await h.command("goToOutlineItem");
  const shown = h.picks[0] as {
    items: unknown[];
    options: { placeHolder?: string };
  };
  assert.deepEqual(shown.items, []);
  assert.equal(shown.options.placeHolder, "No outline in this PDF.");
  assert.equal(h.navigations.length, 0);
});

test("Go to Outline Item while outline is loading does not look like empty", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const panel = h.panel([]);
  panel.outline = undefined;
  h.activate(panel);
  h.start();
  h.holdPick();
  const pending = h.command("goToOutlineItem");
  await tick();
  const shown = h.picks[0] as {
    items: unknown[];
    options: { placeHolder?: string };
  };
  assert.equal(shown.items.length, 0);
  assert.equal(shown.options.placeHolder, "Loading outline…");
  assert.equal(h.livePicker?.busy, true);
  assert.notEqual(
    shown.options.placeHolder,
    "No outline in this PDF.",
    "undefined (loading) must not use the empty-outline placeholder",
  );

  const outline = [heading("Chapter", 1)];
  panel.outline = outline;
  h.changed();
  await tick();
  assert.equal(h.livePicker?.busy, false);
  assert.equal(h.livePicker?.placeholder, "Go to outline item…");
  assert.deepEqual(
    h.livePicker?.items.map((item) => item.label),
    ["Chapter"],
  );

  h.setPick({ label: "Chapter" });
  h.releasePick();
  await pending;
  assert.deepEqual(h.navigations, [{ panel, page: 1, top: 0 }]);
});

test("Go to Outline Item leaves the picker's rows alone while the outline stays the same", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const panel = h.panel([heading("Chapter", 1)]);
  h.activate(panel);
  h.start();
  h.holdPick();
  const pending = h.command("goToOutlineItem");
  await tick();
  const picker = h.livePicker!;
  let rows = picker.items;
  let assignments = 0;
  Object.defineProperty(picker, "items", {
    get: () => rows,
    set: (next: typeof rows) => {
      assignments++;
      rows = next;
    },
  });
  panel.view = { page: 2, readingPage: 2, top: 10 };
  h.changed();
  h.changed();
  h.changed();
  await tick();
  assert.equal(assignments, 0, "the same outline keeps the same rows");
  panel.outline = [heading("Other chapter", 3)];
  h.changed();
  await tick();
  assert.equal(assignments, 1);
  assert.deepEqual(
    rows.map((row) => row.label),
    ["Other chapter"],
  );
  h.releasePick();
  await pending;
});

test("Go to Outline Item ignores a choice after the outline reloads", async (t) => {
  const h = harness();
  t.after(h.dispose);
  const first = [heading("Old chapter", 1)];
  const panel = h.panel(first);
  h.activate(panel);
  h.start();
  h.holdPick();
  const pending = h.command("goToOutlineItem");
  await tick();
  const staleChoice = (
    h.picks[0] as { items: { label: string; page: number; outline: unknown }[] }
  ).items[0]!;
  assert.equal(staleChoice.label, "Old chapter");
  // Reload clears then replaces the outline while the picker is open.
  panel.outline = undefined;
  h.changed();
  await tick();
  panel.outline = [heading("New chapter", 2)];
  h.changed();
  await tick();
  // Accept the pre-reload row even though the picker now lists the new outline.
  h.releasePick(staleChoice);
  await pending;
  assert.equal(
    h.navigations.length,
    0,
    "a pick built from the previous outline must not navigate the reloaded PDF",
  );
});

test("Go to Outline Item ignores a choice after the outline view is disposed", async () => {
  const h = harness();
  const panel = h.panel([heading("Chapter", 1)]);
  h.activate(panel);
  h.start();
  h.holdPick();
  const pending = h.command("goToOutlineItem");
  await tick();
  h.setPick({ label: "Chapter" });
  h.dispose();
  h.releasePick();
  await pending;
  assert.equal(h.navigations.length, 0);
});

test("disposal stops event reactions and a reveal in flight cannot follow another node", async () => {
  const h = harness(true);
  const panel = h.panel([heading("First", 1), heading("Second", 2)]);
  h.activate(panel);
  let release!: () => void;
  h.hold(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  h.start();
  h.dispose();
  panel.view!.page = 2;
  h.changed();
  h.visibility(true);
  h.setting(true);
  h.hold();
  release();
  await tick();
  assert.equal(h.reveals.length, 1);
  assert.deepEqual(h.warnings, []);
});

test("outline actions contribute Expand All and mutually exclusive overflow Follow Cursor variants", () => {
  const contributes = pdfContributes<{
    commands: { command: string; title: string; icon?: string }[];
    menus: Record<string, { command: string; when: string; group?: string }[]>;
    configuration: {
      properties: Record<string, { type: string; default: boolean }>;
    };
  }>();
  assert.deepEqual(
    contributes.configuration.properties[SETTING]?.default,
    true,
  );
  assert.equal(contributes.configuration.properties[SETTING]?.type, "boolean");
  const menus = contributes.menus["view/title"]!;
  const expand = menus.find(
    (item) => item.command === "vscodian.pdf.expandOutline",
  )!;
  assert.equal(
    expand.when,
    "view == vscodian.markdown.outline && vscodian.outline.side == pdf",
  );
  assert.equal(expand.group, "navigation@1");
  for (const [name, checked] of [
    ["enableOutlineFollowCursor", false],
    ["disableOutlineFollowCursor", true],
  ] as const) {
    const command = `vscodian.pdf.${name}`;
    const definition = contributes.commands.find(
      (item) => item.command === command,
    )!;
    assert.equal(definition.title, "Follow Cursor");
    assert.equal(definition.icon, checked ? "$(check)" : undefined);
    const menu = menus.find((item) => item.command === command)!;
    assert.equal(
      menu.when,
      `view == vscodian.markdown.outline && vscodian.outline.side == pdf && ${checked ? "" : "!"}${CONTEXT}`,
    );
    assert.ok(
      !menu.group?.startsWith("navigation"),
      "Follow Cursor belongs in the overflow menu",
    );
  }
});

test("follow is an accordion: the reading position's parents and own children open, other branches close", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const intro = heading("Intro", 1);
  const detail = heading("Detail", 3);
  const part = heading("Part", 3, [detail], 0);
  const chapter = heading("Chapter", 2, [part]);
  const appendix = heading("Appendix", 5, [heading("A.1", 5, [], 200)]);
  const panel = h.panel([intro, chapter, appendix]);
  h.activate(panel);
  h.start();
  await tick();
  const collapses = () =>
    h.executed.filter((command) => command === COLLAPSE_ALL).length;
  assert.equal(collapses(), 1, "every other branch closes");
  assert.deepEqual(h.selected(), [intro]);
  // Into the chapter's part: the chapter and the part open. Nothing open has
  // to close, so the tree is not collapsed (it would flash shut and open).
  h.reveals.length = 0;
  panel.view = { page: 3, readingPage: 3, top: 0 };
  h.changed();
  await tick();
  assert.equal(collapses(), 1);
  assert.deepEqual(
    h.reveals.map((reveal) => [reveal.item.title, reveal.options.expand]),
    [
      ["Chapter", true],
      ["Part", true],
      ["Detail", false],
    ],
  );
  assert.deepEqual(h.selected(), [detail]);
  // Still under the same branches: nothing closes again.
  panel.view = { page: 3, readingPage: 3, top: 0 };
  h.changed();
  await tick();
  assert.equal(collapses(), 1);
  // On to the appendix: the chapter closes, the appendix opens.
  panel.view = { page: 5, readingPage: 5, top: 0 };
  h.changed();
  await tick();
  assert.equal(collapses(), 2);
  assert.deepEqual(h.selected().at(-1), appendix);
});

test("follow opens only the rows that are not open yet when no branch has to close", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const part = heading("Part", 2, [heading("Detail", 3)], 0);
  const chapter = heading("Chapter", 1, [part]);
  const panel = h.panel([chapter]);
  h.activate(panel);
  h.start();
  await tick();
  const collapses = () =>
    h.executed.filter((command) => command === COLLAPSE_ALL).length;
  // On the chapter itself: it opens.
  assert.equal(collapses(), 1);
  h.reveals.length = 0;
  // Into the part: the chapter is open already, only the part opens.
  panel.view = { page: 2, readingPage: 2, top: 0 };
  h.changed();
  await tick();
  assert.equal(collapses(), 1, "nothing flashes shut");
  assert.deepEqual(
    h.reveals.map((reveal) => [reveal.item.title, reveal.options.expand]),
    [
      ["Part", true],
      ["Part", false],
    ],
  );
  // Back to the chapter's own text: the part must close, so the tree resets.
  panel.view = { page: 1, readingPage: 1, top: 0 };
  h.changed();
  await tick();
  assert.equal(collapses(), 2);
});

test("a click on a bookmark leaves the tree as it is, so a double-click's second click hits the same row", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const intro = heading("Intro", 1, [heading("Background", 1, [], 300)]);
  const chapter = heading("Chapter", 4, [heading("Part", 4, [], 300)]);
  const panel = h.panel([intro, chapter]);
  h.activate(panel);
  h.start();
  await tick();
  const before = h.executed.length;
  const reveals = h.reveals.length;
  // Click "Chapter": the viewer first reports where it was, then lands.
  await h.command("goToOutlineItem", 4, 0);
  h.changed();
  await tick();
  panel.view = { page: 4, readingPage: 4, top: 0 };
  h.changed();
  await tick();
  // The second click of the double-click, and its report.
  await h.command("goToOutlineItem", 4, 0);
  h.changed();
  await tick();
  assert.equal(h.executed.length, before, "nothing closes under the pointer");
  assert.equal(h.reveals.length, reveals, "nothing opens either");
  assert.equal(h.navigations.length, 2);
  // Reading on applies the accordion again.
  panel.view = { page: 4, readingPage: 4, top: 400 };
  h.changed();
  await tick();
  assert.equal(h.executed.at(-1), COLLAPSE_ALL);
  assert.equal(h.selected().at(-1)?.title, "Part");
});

test("with follow on, every branch starts closed; with it off, top-level bookmarks start open", async (t) => {
  const h = harness(true);
  t.after(h.dispose);
  const chapter = heading("Chapter", 1, [heading("Part", 1, [], 300)]);
  h.activate(h.panel([chapter]));
  h.start();
  await tick();
  const state = () =>
    h.provider.toNode(chapter).expanded
      ? TreeItemCollapsibleState.Expanded
      : TreeItemCollapsibleState.Collapsed;
  assert.equal(state(), TreeItemCollapsibleState.Collapsed);
  h.setting(false);
  await tick();
  assert.equal(state(), TreeItemCollapsibleState.Expanded);
});
