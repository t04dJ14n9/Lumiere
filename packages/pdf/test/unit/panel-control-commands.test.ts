import assert from "node:assert/strict";
import { test } from "node:test";
// First: the commands import 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as fake from "./support/fake-vscode";
import type { PdfPanel } from "../../src/extension/plugins/pdf/panel";
import type { PdfPanels } from "../../src/extension/plugins/pdf/panels";
import {
  PANEL_CONTROL_COMMANDS,
  PANEL_CONTROL_IDS,
  type PanelControlId,
} from "../../src/shared/panel-controls";
import { DEFAULT_VIEW_CHOICES } from "../../src/shared/view-settings";
import type { ViewerAction, ViewState } from "../../src/shared/view-state";
import { VIEW_COMMAND_IDS } from "../../src/shared/command-ids";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

const BASE_VIEW: ViewState = {
  ...DEFAULT_VIEW_CHOICES,
  page: 1,
  pageCount: 10,
  zoomPercent: 100,
  fit: null,
  tool: "text",
  canGoBack: false,
  canGoForward: true,
  readingPage: 1,
  zoom: 100,
  top: 0,
  left: 0,
};

/** An editor that records what it is asked to do. */
function editor(name: string, view: Partial<ViewState> = {}) {
  const acts: ViewerAction[] = [];
  return {
    name,
    view: { ...BASE_VIEW, ...view },
    acts,
    act: (action: ViewerAction) => {
      acts.push(action);
    },
  };
}

type Editor = ReturnType<typeof editor>;
type Handler = (argument?: unknown) => unknown;

/**
 * The view commands and the View picker registered on `editors`, where
 * `active` is the one the reader is in; every command that runs and every
 * input or pick the reader is asked for is recorded.
 */
async function setup(editors: Editor[], active: Editor | undefined) {
  const handlers = new Map<string, Handler>();
  const executed: { id: string; args: unknown[] }[] = [];
  const messageHandlers = new Map<string, (...args: never[]) => unknown>();
  const panels = {
    active,
    all: editors,
    onDidChange: () => ({ dispose: () => undefined }),
    handle: (type: string, handler: (...args: never[]) => unknown) => {
      messageHandlers.set(type, handler);
      return { dispose: () => messageHandlers.delete(type) };
    },
  };
  const original = {
    commands: { ...fake.commands },
    window: { ...fake.window },
  };
  Object.assign(fake.commands, {
    registerCommand: (id: string, handler: Handler) => {
      handlers.set(id, handler);
      return { dispose: () => handlers.delete(id) };
    },
    executeCommand: async (id: string, ...args: unknown[]) => {
      executed.push({ id, args });
      return handlers.get(id)?.(...args);
    },
  });
  const { registerViewCommands } =
    await import("../../src/extension/plugins/pdf/view-commands");
  const { registerViewControls } =
    await import("../../src/extension/plugins/pdf/view-controls");
  const { registerPanelControls } =
    await import("../../src/extension/plugins/pdfToolbar/panel-controls");
  const asPanels = panels as unknown as PdfPanels;
  const registrations = [
    registerViewCommands(asPanels),
    registerViewControls(asPanels),
    registerPanelControls(asPanels),
  ];
  return {
    panels,
    handlers,
    executed,
    /** The viewer of `panel` sends a control of its side panel's strip. */
    send: (panel: Editor, control: PanelControlId) =>
      messageHandlers.get("panelControl")?.(
        panel as never,
        { type: "panelControl", control } as never,
      ),
    run: (id: string, argument?: unknown) => {
      const handler = handlers.get(id);
      assert.ok(handler, `${id} is registered`);
      return handler(argument);
    },
    restore: () => {
      for (const registration of registrations) {
        registration.dispose();
      }
      Object.assign(fake.commands, original.commands);
      Object.assign(fake.window, original.window);
    },
  };
}

async function target(panel: Editor) {
  const { PanelTarget } =
    await import("../../src/extension/plugins/pdf/panel-target");
  return new PanelTarget(panel as unknown as PdfPanel);
}

test("page, zoom and find act on the editor the control came from, not the active one", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup([a, b], a);
  const named = await target(b);
  const actions = [
    [VIEW_COMMAND_IDS.previousPage, "previousPage"],
    [VIEW_COMMAND_IDS.nextPage, "nextPage"],
    [VIEW_COMMAND_IDS.zoomIn, "zoomIn"],
    [VIEW_COMMAND_IDS.zoomOut, "zoomOut"],
    [VIEW_COMMAND_IDS.find, "find"],
  ] as const;
  for (const [id] of actions) {
    h.run(id, named);
  }
  assert.deepEqual(
    b.acts,
    actions.map(([, action]) => ({ action })),
  );
  assert.deepEqual(a.acts, []);
  h.restore();
});

test("a command run any other way still acts on the active editor", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup([a, b], a);
  h.run(VIEW_COMMAND_IDS.nextPage);
  // Whatever VS Code hands a command from a menu or a key is not a target.
  h.run(VIEW_COMMAND_IDS.nextPage, { resource: "file:///b.pdf" });
  h.run(VIEW_COMMAND_IDS.nextPage, "b");
  assert.deepEqual(a.acts, [
    { action: "nextPage" },
    { action: "nextPage" },
    { action: "nextPage" },
  ]);
  assert.deepEqual(b.acts, []);
  h.restore();
});

test("Go to Page asks about the named editor's pages and goes there, with another editor active", async () => {
  const a = editor("a", { page: 2, pageCount: 10 });
  const b = editor("b", { page: 7, pageCount: 30 });
  const h = await setup([a, b], a);
  const asked: { prompt?: string; value?: string }[] = [];
  Object.assign(fake.window, {
    showInputBox: async (options: { prompt?: string; value?: string }) => {
      asked.push(options);
      return "25";
    },
  });
  await h.run(VIEW_COMMAND_IDS.goToPage, await target(b));
  assert.deepEqual(
    asked.map((options) => [options.prompt, options.value]),
    [["Type a page number between 1 and 30", "7"]],
  );
  assert.deepEqual(b.acts, [{ action: "goToPage", page: 25 }]);
  assert.deepEqual(a.acts, []);
  h.restore();
});

test("Go to Page with a page given goes there at once, in the active editor", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup([a, b], a);
  await h.run(VIEW_COMMAND_IDS.goToPage, 5);
  assert.deepEqual(a.acts, [{ action: "goToPage", page: 5 }]);
  assert.deepEqual(b.acts, []);
  h.restore();
});

test("an answer is dropped when the editor it was asked for has gone: the named one closed, or the active one left", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup([a, b], a);
  let closeWhileAsking: () => void = () => undefined;
  Object.assign(fake.window, {
    showInputBox: async () => {
      closeWhileAsking();
      return "3";
    },
  });
  // Named: still there, though not active, so it goes.
  closeWhileAsking = () => undefined;
  await h.run(VIEW_COMMAND_IDS.goToPage, await target(b));
  assert.deepEqual(b.acts, [{ action: "goToPage", page: 3 }]);
  // Named, and closed while the box was open.
  closeWhileAsking = () => {
    h.panels.all = [a];
  };
  await h.run(VIEW_COMMAND_IDS.goToPage, await target(b));
  assert.equal(b.acts.length, 1);
  h.panels.all = [a, b];
  // Active, and left for another editor while the box was open: as before.
  closeWhileAsking = () => {
    h.panels.active = b;
  };
  await h.run(VIEW_COMMAND_IDS.goToPage);
  assert.deepEqual(a.acts, []);
  h.restore();
});

/** A Quick Pick the test accepts an item of. */
function quickPick() {
  const picker = {
    title: "",
    placeholder: "",
    items: [] as { label: string; action?: ViewerAction }[],
    selectedItems: [] as unknown[],
    matchOnDescription: true,
    accepted: undefined as (() => void) | undefined,
    hidden: undefined as (() => void) | undefined,
    onDidChangeValue: () => ({ dispose: () => undefined }),
    onDidAccept: (listener: () => void) => {
      picker.accepted = listener;
      return { dispose: () => undefined };
    },
    onDidHide: (listener: () => void) => {
      picker.hidden = listener;
      return { dispose: () => undefined };
    },
    show: () => undefined,
    hide: () => picker.hidden?.(),
    dispose: () => undefined,
    pick(label: string) {
      picker.selectedItems = [
        picker.items.find((item) => item.label.includes(label)),
      ];
      picker.accepted?.();
    },
  };
  return picker;
}

test("the zoom picker shows the named editor's zoom and sets it there, with another editor active", async () => {
  const a = editor("a", { zoomPercent: 80 });
  const b = editor("b", { zoomPercent: 150 });
  const h = await setup([a, b], a);
  const picker = quickPick();
  Object.assign(fake.window, { createQuickPick: () => picker });
  const done = h.run(VIEW_COMMAND_IDS.selectZoom, await target(b));
  await tick();
  assert.equal(picker.title, "Zoom (now 150%)");
  picker.pick("Fit Width");
  await done;
  assert.deepEqual(b.acts, [{ action: "fitWidth" }]);
  assert.deepEqual(a.acts, []);
  h.restore();
});

test("the zoom picker given a level sets it without asking, in the active editor", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup([a, b], a);
  await h.run(VIEW_COMMAND_IDS.selectZoom, 140);
  assert.deepEqual(a.acts, [{ action: "setZoom", percent: 140 }]);
  assert.deepEqual(b.acts, []);
  h.restore();
});

test("the View picker marks the named editor's choices and acts on it; Custom percentage opens the zoom picker for it", async () => {
  const a = editor("a", { fit: "width" });
  const b = editor("b", { fit: "page" });
  const h = await setup([a, b], a);
  let items: { label: string; description?: string; action?: ViewerAction }[] =
    [];
  let choose = "Fit width";
  Object.assign(fake.window, {
    showQuickPick: async (offered: typeof items) => {
      items = offered;
      return offered.find((item) => item.label === choose);
    },
  });
  const named = await target(b);
  await h.run("lumiere.pdf.selectView", named);
  assert.deepEqual(
    items
      .filter((item) => item.description === "current")
      .map((item) => item.label)
      .slice(0, 1),
    ["Fit page"],
  );
  assert.deepEqual(b.acts, [{ action: "fitWidth" }]);
  choose = "Custom percentage…";
  const picker = quickPick();
  Object.assign(fake.window, { createQuickPick: () => picker });
  const done = h.run("lumiere.pdf.selectView", named);
  await tick();
  await tick();
  // The zoom picker was opened by the command, for the same editor.
  const zoom = h.executed.find(
    (call) => call.id === VIEW_COMMAND_IDS.selectZoom,
  );
  assert.equal((zoom?.args[0] as { panel: unknown }).panel, b);
  picker.pick("Actual size");
  await done;
  assert.deepEqual(b.acts.at(-1), { action: "actualSize" });
  assert.deepEqual(a.acts, []);
  h.restore();
});

test("the view commands register the commands of the find, View, page and zoom controls", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup([a, b], a);
  for (const control of PANEL_CONTROL_IDS) {
    if (
      control === "historyBack" ||
      control === "historyForward" ||
      control === "pageColors"
    ) {
      // Registered by the history and toolbar plugins.
      continue;
    }
    assert.ok(h.handlers.has(PANEL_CONTROL_COMMANDS[control]), control);
  }
  h.restore();
});

test("a control sent from an editor's side panel runs its command for that editor, with another active", async () => {
  const a = editor("a", { pageCount: 10 });
  const b = editor("b", { pageCount: 30, page: 7 });
  const h = await setup([a, b], a);
  await h.send(b, "nextPage");
  await h.send(b, "zoomIn");
  await h.send(b, "find");
  assert.deepEqual(b.acts, [
    { action: "nextPage" },
    { action: "zoomIn" },
    { action: "find" },
  ]);
  assert.deepEqual(a.acts, []);
  const asked: (string | undefined)[] = [];
  Object.assign(fake.window, {
    showInputBox: async (options: { prompt?: string }) => {
      asked.push(options.prompt);
      return "12";
    },
  });
  await h.send(b, "page");
  assert.deepEqual(asked, ["Type a page number between 1 and 30"]);
  assert.deepEqual(b.acts.at(-1), { action: "goToPage", page: 12 });
  assert.deepEqual(a.acts, []);
  h.restore();
});

test("each control is run by exactly its command, handed the editor that sent it", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup([a, b], a);
  Object.assign(fake.commands, {
    executeCommand: async (id: string, ...args: unknown[]) => {
      h.executed.push({ id, args });
    },
  });
  for (const control of PANEL_CONTROL_IDS) {
    await h.send(b, control);
  }
  assert.deepEqual(
    h.executed.map((call) => call.id),
    PANEL_CONTROL_IDS.map((control) => PANEL_CONTROL_COMMANDS[control]),
  );
  for (const call of h.executed) {
    assert.equal(call.args.length, 1, call.id);
    assert.equal((call.args[0] as { panel: unknown }).panel, b, call.id);
  }
  h.restore();
});
