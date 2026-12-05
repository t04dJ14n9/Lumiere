import assert from "node:assert/strict";
import { test } from "node:test";
// First: the history plugin imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as fake from "./support/fake-vscode";
import type { PdfPanel } from "../../src/extension/plugins/pdf/panel";
import type { PdfPanels } from "../../src/extension/plugins/pdf/panels";
import { HISTORY_COMMAND_IDS } from "../../src/shared/command-ids";
import type { ReadingPosition } from "../../src/shared/reading-position";
import { DEFAULT_VIEW_CHOICES } from "../../src/shared/view-settings";

const at = (page: number): ReadingPosition => ({
  ...DEFAULT_VIEW_CHOICES,
  page,
  top: 0,
  left: 0,
  zoom: 100,
});

/** An editor with a jump behind it: it is on page 9, having come from page 2. */
function editor(name: string) {
  const restored: ReadingPosition[] = [];
  const state = { cancelled: 0, hold: undefined as Promise<void> | undefined };
  return {
    name,
    restored,
    state,
    uri: { toString: () => `file:///${name}.pdf` },
    view: { page: 9 },
    historyButtons: { set: () => undefined },
    capturePosition: async () => ({ position: at(9), intent: 1 }),
    restoreHistory: async (position: ReadingPosition) => {
      await state.hold;
      restored.push(position);
      return position;
    },
    cancelHistoryRestore: () => {
      state.cancelled++;
    },
  };
}

type Editor = ReturnType<typeof editor>;

async function setup(active: Editor, others: Editor[]) {
  const all = [active, ...others];
  const panels = {
    active,
    all,
    onDidChange: () => ({ dispose: () => undefined }),
  };
  const { PdfHistories } =
    await import("../../src/extension/plugins/pdfHistory/histories");
  const { registerHistoryCommands } =
    await import("../../src/extension/plugins/pdfHistory/commands");
  const { PanelTarget } =
    await import("../../src/extension/plugins/pdf/panel-target");
  const histories = new PdfHistories(panels as unknown as PdfPanels);
  for (const panel of all) {
    histories.recordJump(panel as unknown as PdfPanel, at(2), at(9));
  }
  const handlers = new Map<string, (argument?: unknown) => unknown>();
  const original = { ...fake.commands };
  Object.assign(fake.commands, {
    registerCommand: (id: string, handler: (argument?: unknown) => unknown) => {
      handlers.set(id, handler);
      return { dispose: () => handlers.delete(id) };
    },
  });
  registerHistoryCommands(panels as unknown as PdfPanels, histories);
  return {
    panels,
    histories,
    back: (argument?: unknown) =>
      handlers.get(HISTORY_COMMAND_IDS.historyBack)?.(argument),
    forward: (argument?: unknown) =>
      handlers.get(HISTORY_COMMAND_IDS.historyForward)?.(argument),
    named: (panel: Editor) => new PanelTarget(panel as unknown as PdfPanel),
    restore: () => Object.assign(fake.commands, original),
  };
}

test("Back from an editor's own side panel goes back in that editor, with another editor active", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup(a, [b]);
  await h.back(h.named(b));
  assert.deepEqual(b.restored, [at(2)]);
  assert.deepEqual(a.restored, []);
  // Forward from the same side panel returns it.
  await h.forward(h.named(b));
  assert.deepEqual(b.restored, [at(2), at(9)]);
  assert.deepEqual(a.restored, []);
  h.restore();
});

test("Back from the status bar or a key goes back in the active editor, as before", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup(a, [b]);
  await h.back();
  assert.deepEqual(a.restored, [at(2)]);
  assert.deepEqual(b.restored, []);
  h.restore();
});

test("the history of an editor that is not the active one does not move unless its own side panel asks", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup(a, [b]);
  assert.equal(
    await h.histories.traverse(b as unknown as PdfPanel, "back"),
    false,
  );
  assert.deepEqual(b.restored, []);
  h.restore();
});

test("a traversal the editor's own side panel asked for is not cancelled when another editor is the active one; any other still is", async () => {
  const a = editor("a");
  const b = editor("b");
  const h = await setup(a, [b]);
  let release: () => void = () => undefined;
  b.state.hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const running = h.back(h.named(b)) as Promise<unknown>;
  await new Promise<void>((resolve) => setImmediate(resolve));
  h.histories.panelsChanged();
  assert.equal(b.state.cancelled, 0);
  release();
  await running;
  assert.deepEqual(b.restored, [at(2)]);
  // The active editor's own Back, left behind while it runs, is cancelled.
  a.state.hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const left = h.back() as Promise<unknown>;
  await new Promise<void>((resolve) => setImmediate(resolve));
  h.panels.active = b;
  h.histories.panelsChanged();
  assert.equal(a.state.cancelled, 1);
  release();
  assert.equal(await left, false);
  h.restore();
});
