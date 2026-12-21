import assert from "node:assert/strict";
import { test } from "node:test";
// First: the status bar imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as fake from "./support/fake-vscode";
import type { PdfPanels } from "../../src/extension/plugins/pdf/panels";
import type { ViewState } from "../../src/shared/view-state";
import { DEFAULT_VIEW_CHOICES } from "../../src/shared/view-settings";

interface Entry {
  name: string;
  text: string;
  tooltip: string;
  command: unknown;
  shown: boolean;
}

const VIEW: ViewState = {
  ...DEFAULT_VIEW_CHOICES,
  page: 4,
  pageCount: 15,
  zoomPercent: 164,
  fit: "width",
  tool: "text",
  canGoBack: true,
  canGoForward: false,
  readingPage: 4,
  zoom: "fitWidth",
  top: 0,
  left: 0,
};

/** The status bar on a fake panel, and the entries it made, by their ids. */
async function bar(options: {
  view?: ViewState | undefined;
  history?: { back: boolean; forward: boolean };
  settings?: Record<string, unknown>;
}) {
  const entries = new Map<string, Entry>();
  const original = fake.window.createStatusBarItem;
  const create = (id: string) => {
    const entry: Entry = {
      name: "",
      text: "",
      tooltip: "",
      command: undefined,
      shown: false,
    };
    Object.assign(entry, {
      show: () => {
        entry.shown = true;
      },
      hide: () => {
        entry.shown = false;
      },
      dispose: () => undefined,
    });
    entries.set(id.replace("vscodian.pdf.", ""), entry);
    return entry;
  };
  Object.assign(fake.window, { createStatusBarItem: create });
  fake.configuration.clear();
  for (const [key, value] of Object.entries(options.settings ?? {})) {
    fake.configuration.set(key, value);
  }
  const { StatusBar } =
    await import("../../src/extension/plugins/pdfToolbar/status-bar");
  const panels = {
    active: options.view
      ? {
          view: options.view,
          historyButtons: options.history ?? { back: false, forward: false },
        }
      : undefined,
    onDidChange: () => ({ dispose: () => undefined }),
  };
  const statusBar = new StatusBar(panels as unknown as PdfPanels);
  return {
    entries,
    statusBar,
    restore: () => {
      statusBar.dispose();
      Object.assign(fake.window, { createStatusBarItem: original });
      fake.configuration.clear();
    },
  };
}

/**
 * The page colors setting as the fake returns it to either way of asking: a
 * section's keys are joined to it with a dot, so the whole key under the
 * empty section is `.vscodian.pdf.pageColors`.
 */
const pageColors = (value: string) => ({
  "vscodian.pdf.pageColors": value,
  ".vscodian.pdf.pageColors": value,
});

const text = (entries: Map<string, Entry>) =>
  [...entries].map(([id, entry]) => [id, entry.shown, entry.text] as const);

test("the status bar shows the eleven entries with their icons, labels and live text", async () => {
  const h = await bar({
    view: VIEW,
    history: { back: true, forward: false },
    settings: pageColors("follow"),
  });
  assert.deepEqual(text(h.entries), [
    ["historyBack", true, "$(arrow-left)"],
    ["historyForward", true, "$(arrow-right)"],
    ["find", true, "$(search)"],
    ["view", true, "$(layout) View"],
    ["pageColors", true, "$(color-mode) Follow (Dark)"],
    ["page", true, "Page 4 / 15"],
    ["previousPage", true, "$(chevron-up)"],
    ["nextPage", true, "$(chevron-down)"],
    ["zoom", true, "Fit Width (164%)"],
    ["zoomOut", true, "$(zoom-out)"],
    ["zoomIn", true, "$(zoom-in)"],
  ]);
  assert.equal(
    h.entries.get("pageColors")?.tooltip,
    "Page colors: Follow (click to cycle)",
  );
  assert.equal(
    h.entries.get("find")?.tooltip,
    process.platform === "darwin" ? "Find in PDF (⌘F)" : "Find in PDF (Ctrl+F)",
  );
  assert.equal(h.entries.get("zoom")?.tooltip, "Pick a Zoom…");
  h.restore();
});

test("each entry runs its command; a turn or a step with nowhere to go runs none", async () => {
  const h = await bar({ view: VIEW, history: { back: true, forward: false } });
  const commands = [...h.entries].map(([id, entry]) => [id, entry.command]);
  assert.deepEqual(commands, [
    ["historyBack", "vscodian.pdf.historyBack"],
    ["historyForward", undefined],
    ["find", "vscodian.pdf.find"],
    ["view", "vscodian.pdf.selectView"],
    ["pageColors", "vscodian.pdf.cyclePageColors"],
    ["page", "vscodian.pdf.goToPage"],
    ["previousPage", "vscodian.pdf.previousPage"],
    ["nextPage", undefined],
    ["zoom", "vscodian.pdf.selectZoom"],
    ["zoomOut", "vscodian.pdf.zoomOut"],
    ["zoomIn", "vscodian.pdf.zoomIn"],
  ]);
  h.restore();
});

test("page colors set by hand show as chosen", async () => {
  const h = await bar({
    view: VIEW,
    settings: pageColors("normal"),
  });
  assert.equal(h.entries.get("pageColors")?.text, "$(color-mode) Normal");
  assert.equal(
    h.entries.get("pageColors")?.tooltip,
    "Page colors: Normal (click to cycle)",
  );
  h.restore();
});

test("statusBarButtons never leaves the View, page colors, page and zoom; none hides every entry; no PDF hides them too", async () => {
  const never = await bar({
    view: VIEW,
    settings: { "vscodian.pdf.toolbar.statusBarButtons": "never" },
  });
  assert.deepEqual(
    [...never.entries].filter(([, entry]) => entry.shown).map(([id]) => id),
    ["view", "pageColors", "page", "zoom"],
  );
  never.restore();
  const none = await bar({
    view: VIEW,
    settings: { "vscodian.pdf.toolbar.mode": "none" },
  });
  assert.deepEqual(
    [...none.entries].filter(([, entry]) => entry.shown),
    [],
  );
  none.restore();
  const closed = await bar({ view: undefined });
  assert.deepEqual(
    [...closed.entries].filter(([, entry]) => entry.shown),
    [],
  );
  closed.restore();
});
