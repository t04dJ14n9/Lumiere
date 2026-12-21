/**
 * The viewer's eleven controls, as the status bar and the side panel's strip
 * show them: one list, so the two have the same order, icons, text, tooltips
 * and commands. The status bar draws them as entries; the strip, which goes
 * with the PDF into a floating window that has no status bar, draws them as
 * buttons and asks the extension to run the control's command (`panelControl`
 * in `side-panel-messages.ts`).
 *
 * Text is made when asked (`panelControlViews`), not when this module loads:
 * a webview has its translations only after its page has read them.
 */
import { t } from "@workshop/l10n";
import {
  HISTORY_COMMAND_IDS,
  TOOLBAR_COMMAND_IDS,
  VIEW_COMMAND_IDS,
  VIEW_CONTROL_COMMAND_IDS,
} from "./command-ids";
import {
  pageColorsLabel,
  pageColorsText,
  type PageColorsState,
} from "./page-colors";
import type { ToolbarMode } from "./toolbar-settings";
import { pageLabel, zoomLabel, type ViewState } from "./view-state";

/**
 * Left to right, as the status bar lays them out. History sits left of find;
 * page colors near View, left of page and zoom, so those stay rightmost; each
 * label is left of its buttons, so a width change does not move a button the
 * reader clicks again.
 */
export const PANEL_CONTROL_IDS = [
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
] as const;

export type PanelControlId = (typeof PANEL_CONTROL_IDS)[number];

/**
 * What stays together when the strip wraps in a narrow panel: a label is
 * never parted from its buttons. In `PANEL_CONTROL_IDS` order.
 */
export const PANEL_CONTROL_GROUPS: readonly (readonly PanelControlId[])[] = [
  ["historyBack", "historyForward", "find", "view", "pageColors"],
  ["page", "previousPage", "nextPage"],
  ["zoom", "zoomOut", "zoomIn"],
];

/**
 * Whether a value from the untrusted viewer names one of the controls. The
 * list is the allowlist: nothing else, such as a command id or an inherited
 * property name, passes.
 */
export function isPanelControlId(value: unknown): value is PanelControlId {
  return (
    typeof value === "string" &&
    (PANEL_CONTROL_IDS as readonly string[]).includes(value)
  );
}

/** The command each control runs, for a status bar entry and for the strip alike. */
export const PANEL_CONTROL_COMMANDS: Readonly<Record<PanelControlId, string>> =
  {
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
  };

/** What the controls show of the viewer: the page, the zoom, the history and the page colors. */
export interface PanelControlsState {
  view: Pick<
    ViewState,
    "page" | "pageCount" | "zoomPercent" | "fit" | "canGoBack" | "canGoForward"
  >;
  /** Whether Back and Forward have a place to go to. */
  history: { back: boolean; forward: boolean };
  pageColors: PageColorsState;
}

/** One control, as it is to be drawn now. */
export interface PanelControlView {
  id: PanelControlId;
  /** The status bar entry's name, as its context menu lists it. */
  name: string;
  /** A codicon's name, without `$(` and `)`; the page and zoom labels have none. */
  icon?: string;
  /** The text beside the icon; empty for a control that is its icon alone. */
  text: string;
  tooltip: string;
  /** False when it would do nothing: the first page, the last, no place in the history. */
  enabled: boolean;
  /** One of the buttons that `vscodian.pdf.toolbar.statusBarButtons` can leave out of the status bar. */
  isButton: boolean;
}

type Key = (other: string, mac: string) => string;

/** The controls in `PANEL_CONTROL_IDS` order, with their text for `state`. */
export function panelControlViews(
  state: PanelControlsState,
  options: { mac: boolean },
): PanelControlView[] {
  const key: Key = (other, mac) => (options.mac ? mac : other);
  return [
    ...historyAndFind(state, key),
    ...pageControls(state, key),
    ...zoomControls(state, key),
  ];
}

function historyAndFind(
  { history }: PanelControlsState,
  key: Key,
): PanelControlView[] {
  return [
    {
      id: "historyBack",
      name: t("PDF History Back"),
      icon: "arrow-left",
      text: "",
      tooltip: t("Back to previous location"),
      enabled: history.back,
      isButton: true,
    },
    {
      id: "historyForward",
      name: t("PDF History Forward"),
      icon: "arrow-right",
      text: "",
      tooltip: t("Forward to next location"),
      enabled: history.forward,
      isButton: true,
    },
    {
      id: "find",
      name: t("PDF Find"),
      icon: "search",
      text: "",
      tooltip: t("Find in PDF ({0})", key("Ctrl+F", "⌘F")),
      enabled: true,
      isButton: true,
    },
  ];
}

function pageControls(
  { view, pageColors }: PanelControlsState,
  key: Key,
): PanelControlView[] {
  return [
    {
      id: "view",
      name: t("PDF View"),
      icon: "layout",
      text: t("View"),
      tooltip: t("Choose zoom, page layout and scrolling"),
      enabled: true,
      isButton: false,
    },
    {
      id: "pageColors",
      name: t("PDF Page Colors"),
      icon: "color-mode",
      text: pageColorsText(pageColors),
      tooltip: t(
        "Page colors: {0} (click to cycle)",
        pageColorsLabel(pageColors.setting),
      ),
      enabled: true,
      isButton: false,
    },
    {
      id: "page",
      name: t("PDF Page"),
      text: pageLabel(view),
      tooltip: t("Go to Page… ({0})", key("Ctrl+G", "⌃G")),
      enabled: true,
      isButton: false,
    },
    {
      id: "previousPage",
      name: t("PDF Previous Page"),
      icon: "chevron-up",
      text: "",
      tooltip: t("Previous Page ({0})", key("Alt+PageUp", "⌥PageUp")),
      enabled: view.canGoBack,
      isButton: true,
    },
    {
      id: "nextPage",
      name: t("PDF Next Page"),
      icon: "chevron-down",
      text: "",
      tooltip: t("Next Page ({0})", key("Alt+PageDown", "⌥PageDown")),
      enabled: view.canGoForward,
      isButton: true,
    },
  ];
}

function zoomControls(
  { view }: PanelControlsState,
  key: Key,
): PanelControlView[] {
  return [
    {
      id: "zoom",
      name: t("PDF Zoom"),
      text: zoomLabel(view),
      tooltip: t("Pick a Zoom…"),
      enabled: true,
      isButton: false,
    },
    {
      id: "zoomOut",
      name: t("PDF Zoom Out"),
      icon: "zoom-out",
      text: "",
      tooltip: t("Zoom Out ({0})", key("Ctrl+-", "⌘-")),
      enabled: true,
      isButton: true,
    },
    {
      id: "zoomIn",
      name: t("PDF Zoom In"),
      icon: "zoom-in",
      text: "",
      tooltip: t("Zoom In ({0})", key("Ctrl+=", "⌘=")),
      enabled: true,
      isButton: true,
    },
  ];
}

/**
 * Whether the side panel draws the strip: while it is open, unless the
 * reader turned the controls off (`vscodian.pdf.toolbar.mode` `none`).
 */
export function showsPanelControls(
  sidePanelOpen: boolean,
  mode: ToolbarMode,
): boolean {
  return sidePanelOpen && mode !== "none";
}
