import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HISTORY_COMMAND_IDS,
  RUNTIME_COMMAND_IDS,
  TOOLBAR_COMMAND_IDS,
  VIEW_COMMAND_IDS,
  VIEW_CONTROL_COMMAND_IDS,
} from "../../src/shared/command-ids";
import {
  PANEL_CONTROL_COMMANDS,
  PANEL_CONTROL_GROUPS,
  PANEL_CONTROL_IDS,
  isPanelControlId,
  panelControlViews,
  showsPanelControls,
  type PanelControlId,
  type PanelControlsState,
} from "../../src/shared/panel-controls";
import { STATUS_BAR_ORDER } from "../../src/extension/plugins/pdfToolbar/status-bar-layout";

const STATE: PanelControlsState = {
  view: {
    page: 4,
    pageCount: 15,
    zoomPercent: 164,
    fit: "width",
    canGoBack: true,
    canGoForward: false,
  },
  history: { back: true, forward: false },
  pageColors: { setting: "follow", effective: "dark" },
};

function view(id: PanelControlId, state = STATE, mac = false) {
  const found = panelControlViews(state, { mac }).find(
    (entry) => entry.id === id,
  );
  assert.ok(found, id);
  return found;
}

test("the controls are the status bar's eleven, in its order", () => {
  assert.deepEqual(
    [...PANEL_CONTROL_IDS],
    [
      "historyBack",
      "historyForward",
      "find",
      "view",
      "pageColors",
      "page",
      "previousPage",
      "nextPage",
      "zoom",
      "zoomOut",
      "zoomIn",
    ],
  );
  assert.deepEqual([...STATUS_BAR_ORDER], [...PANEL_CONTROL_IDS]);
  assert.deepEqual(
    panelControlViews(STATE, { mac: false }).map((entry) => entry.id),
    [...PANEL_CONTROL_IDS],
  );
});

test("the groups that stay together when the strip wraps keep that order", () => {
  assert.deepEqual([...PANEL_CONTROL_GROUPS.flat()], [...PANEL_CONTROL_IDS]);
  // A label stays with its buttons, so wrapping never parts them.
  assert.deepEqual(PANEL_CONTROL_GROUPS[1], [
    "page",
    "previousPage",
    "nextPage",
  ]);
  assert.deepEqual(PANEL_CONTROL_GROUPS[2], ["zoom", "zoomOut", "zoomIn"]);
});

test("only the controls' own ids are accepted: no command id, no inherited name, no non-string", () => {
  for (const id of PANEL_CONTROL_IDS) {
    assert.equal(isPanelControlId(id), true, id);
  }
  for (const bad of [
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "vscodian.pdf.find",
    "workbench.action.files.save",
    "Find",
    "find ",
    "",
    undefined,
    null,
    5,
    ["find"],
    { id: "find" },
  ]) {
    assert.equal(isPanelControlId(bad), false, String(bad));
  }
});

test("each control runs the command its status bar entry runs, and every one is a registered command", () => {
  assert.deepEqual(PANEL_CONTROL_COMMANDS, {
    historyBack: HISTORY_COMMAND_IDS.historyBack,
    historyForward: HISTORY_COMMAND_IDS.historyForward,
    find: VIEW_COMMAND_IDS.find,
    view: VIEW_CONTROL_COMMAND_IDS.selectView,
    pageColors: TOOLBAR_COMMAND_IDS.cyclePageColors,
    page: VIEW_COMMAND_IDS.goToPage,
    previousPage: VIEW_COMMAND_IDS.previousPage,
    nextPage: VIEW_COMMAND_IDS.nextPage,
    zoom: VIEW_COMMAND_IDS.selectZoom,
    zoomOut: VIEW_COMMAND_IDS.zoomOut,
    zoomIn: VIEW_COMMAND_IDS.zoomIn,
  });
  for (const id of PANEL_CONTROL_IDS) {
    assert.ok(RUNTIME_COMMAND_IDS.includes(PANEL_CONTROL_COMMANDS[id]), id);
  }
});

test("the live text is the page, the zoom or fit, and the page colors, as the status bar writes them", () => {
  assert.equal(view("page").text, "Page 4 / 15");
  assert.equal(view("zoom").text, "Fit Width (164%)");
  assert.equal(
    view("zoom", { ...STATE, view: { ...STATE.view, fit: null } }).text,
    "164%",
  );
  assert.equal(
    view("zoom", { ...STATE, view: { ...STATE.view, fit: "page" } }).text,
    "Fit Page (164%)",
  );
  assert.equal(view("pageColors").text, "Follow (Dark)");
  assert.equal(
    view("pageColors").tooltip,
    "Page colors: Follow (click to cycle)",
  );
  const dark: PanelControlsState = {
    ...STATE,
    pageColors: { setting: "dark", effective: "dark" },
  };
  assert.equal(view("pageColors", dark).text, "Dark");
  assert.equal(
    view("pageColors", dark).tooltip,
    "Page colors: Dark (click to cycle)",
  );
  const light: PanelControlsState = {
    ...STATE,
    pageColors: { setting: "follow", effective: "normal" },
  };
  assert.equal(view("pageColors", light).text, "Follow (Normal)");
});

test("the icons, other text and tooltips are the status bar's, with shortcuts as this platform writes them", () => {
  const rows = (mac: boolean) =>
    panelControlViews(STATE, { mac }).map(
      ({ id, icon, text, tooltip }) => [id, icon, text, tooltip] as const,
    );
  assert.deepEqual(rows(false), [
    ["historyBack", "arrow-left", "", "Back to previous location"],
    ["historyForward", "arrow-right", "", "Forward to next location"],
    ["find", "search", "", "Find in PDF (Ctrl+F)"],
    ["view", "layout", "View", "Choose zoom, page layout and scrolling"],
    [
      "pageColors",
      "color-mode",
      "Follow (Dark)",
      "Page colors: Follow (click to cycle)",
    ],
    ["page", undefined, "Page 4 / 15", "Go to Page… (Ctrl+G)"],
    ["previousPage", "chevron-up", "", "Previous Page (Alt+PageUp)"],
    ["nextPage", "chevron-down", "", "Next Page (Alt+PageDown)"],
    ["zoom", undefined, "Fit Width (164%)", "Pick a Zoom…"],
    ["zoomOut", "zoom-out", "", "Zoom Out (Ctrl+-)"],
    ["zoomIn", "zoom-in", "", "Zoom In (Ctrl+=)"],
  ]);
  const mac = new Map(rows(true).map(([id, , , tooltip]) => [id, tooltip]));
  assert.equal(mac.get("find"), "Find in PDF (⌘F)");
  assert.equal(mac.get("page"), "Go to Page… (⌃G)");
  assert.equal(mac.get("previousPage"), "Previous Page (⌥PageUp)");
  assert.equal(mac.get("nextPage"), "Next Page (⌥PageDown)");
  assert.equal(mac.get("zoomOut"), "Zoom Out (⌘-)");
  assert.equal(mac.get("zoomIn"), "Zoom In (⌘=)");
});

test("a page turn or a step in the history that has nowhere to go is not enabled", () => {
  assert.equal(view("previousPage").enabled, true);
  assert.equal(view("nextPage").enabled, false);
  assert.equal(view("historyBack").enabled, true);
  assert.equal(view("historyForward").enabled, false);
  const edges: PanelControlsState = {
    ...STATE,
    view: { ...STATE.view, canGoBack: false, canGoForward: true },
    history: { back: false, forward: true },
  };
  assert.equal(view("previousPage", edges).enabled, false);
  assert.equal(view("nextPage", edges).enabled, true);
  assert.equal(view("historyBack", edges).enabled, false);
  assert.equal(view("historyForward", edges).enabled, true);
  for (const id of [
    "find",
    "view",
    "pageColors",
    "page",
    "zoom",
    "zoomOut",
    "zoomIn",
  ] as const) {
    assert.equal(view(id, edges).enabled, true, id);
  }
});

test("the buttons are the entries that statusBarButtons can leave out; the labels and the View stay", () => {
  const buttons = panelControlViews(STATE, { mac: false })
    .filter((entry) => entry.isButton)
    .map((entry) => entry.id);
  assert.deepEqual(buttons, [
    "historyBack",
    "historyForward",
    "find",
    "previousPage",
    "nextPage",
    "zoomOut",
    "zoomIn",
  ]);
});

test("every control has a name, and only the icon-only ones have no text", () => {
  for (const entry of panelControlViews(STATE, { mac: false })) {
    assert.notEqual(entry.name, "", entry.id);
    assert.notEqual(entry.tooltip, "", entry.id);
    assert.ok(entry.icon !== undefined || entry.text !== "", entry.id);
  }
});

test("the strip is shown while the side panel is open and the controls are not turned off", () => {
  assert.equal(showsPanelControls(true, "chrome"), true);
  assert.equal(showsPanelControls(true, "slim"), true);
  assert.equal(showsPanelControls(true, "none"), false);
  assert.equal(showsPanelControls(false, "chrome"), false);
  assert.equal(showsPanelControls(false, "none"), false);
});
