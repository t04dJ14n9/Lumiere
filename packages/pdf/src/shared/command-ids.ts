import { ANNOTATION_COLORS, type MarkToolId } from "./annotation-tools";

/**
 * Command ids passed to `vscode.commands.registerCommand`.
 * Each registration site imports from here. `contributes.commands` must
 * list the same ids (`RUNTIME_COMMAND_IDS`).
 */

export const VIEW_COMMAND_IDS = {
  previousPage: "vscodian.pdf.previousPage",
  nextPage: "vscodian.pdf.nextPage",
  previousPageKeepingPlace: "vscodian.pdf.previousPageKeepingPlace",
  nextPageKeepingPlace: "vscodian.pdf.nextPageKeepingPlace",
  zoomIn: "vscodian.pdf.zoomIn",
  zoomOut: "vscodian.pdf.zoomOut",
  fitWidth: "vscodian.pdf.fitWidth",
  fitPage: "vscodian.pdf.fitPage",
  find: "vscodian.pdf.find",
  selectTextTool: "vscodian.pdf.selectTextTool",
  selectRegionTool: "vscodian.pdf.selectRegionTool",
  editAnnotationNote: "vscodian.pdf.editAnnotationNote",
  highlightWithNote: "vscodian.pdf.highlightWithNote",
  annotationUndo: "vscodian.pdf.annotationUndo",
  annotationRedo: "vscodian.pdf.annotationRedo",
  annotationRetrySave: "vscodian.pdf.annotationRetrySave",
  saveAnnotationsIntoPdf: "vscodian.pdf.saveAnnotationsIntoPdf",
  exportAnnotatedCopy: "vscodian.pdf.exportAnnotatedCopy",
  deleteAnnotation: "vscodian.pdf.deleteAnnotation",
  goToPage: "vscodian.pdf.goToPage",
  selectZoom: "vscodian.pdf.selectZoom",
} as const;

/** Mark the selected text: the context menu's Highlight, Underline, Strikeout and Squiggly. */
export const MARK_COMMAND_IDS: Readonly<Record<MarkToolId, string>> = {
  highlight: "vscodian.pdf.highlightSelection",
  underline: "vscodian.pdf.underlineSelection",
  strikeout: "vscodian.pdf.strikeoutSelection",
  squiggly: "vscodian.pdf.squigglySelection",
};

/** The Change Color submenu: one command per colour, `vscodian.pdf.annotationColor.yellow`. */
export const ANNOTATION_COLOR_COMMAND_IDS: readonly {
  readonly id: string;
  readonly color: (typeof ANNOTATION_COLORS)[number];
}[] = ANNOTATION_COLORS.map((color) => ({
  id: `vscodian.pdf.annotationColor.${color.id}`,
  color,
}));

/** Layout, scrolling and the View picker. Suffixes in `view-options.ts` stay short; the full id is only this map. */
export const VIEW_CONTROL_COMMAND_IDS = {
  actualSize: "vscodian.pdf.actualSize",
  singlePage: "vscodian.pdf.singlePage",
  twoPageSpread: "vscodian.pdf.twoPageSpread",
  twoPageCover: "vscodian.pdf.twoPageCover",
  continuousScroll: "vscodian.pdf.continuousScroll",
  pageByPage: "vscodian.pdf.pageByPage",
  verticalScroll: "vscodian.pdf.verticalScroll",
  horizontalScroll: "vscodian.pdf.horizontalScroll",
  selectView: "vscodian.pdf.selectView",
} as const;

export const OPEN_NATIVE_LINK_COMMAND_ID = "vscodian.pdf.openNativeLink";
export const OPEN_LOCATION_COMMAND_ID = "vscodian.pdf.openLocation";

export const SETTINGS_COMMAND_IDS = {
  openSettings: "vscodian.pdf.openSettings",
  changeSetting: "vscodian.pdf.changeSetting",
  toggleSmoothScrolling: "vscodian.pdf.toggleSmoothScrolling",
  toggleKeyboardShortcuts: "vscodian.pdf.toggleKeyboardShortcuts",
  setDefaultZoom: "vscodian.pdf.setDefaultZoom",
  setDefaultPageLayout: "vscodian.pdf.setDefaultPageLayout",
  setDefaultScrollMode: "vscodian.pdf.setDefaultScrollMode",
} as const;

export const ZEN_COMMAND_IDS = {
  enterZen: "vscodian.pdf.enterZen",
  exitZen: "vscodian.pdf.exitZen",
} as const;

export const HISTORY_COMMAND_IDS = {
  historyBack: "vscodian.pdf.historyBack",
  historyForward: "vscodian.pdf.historyForward",
} as const;

export const TOOLBAR_COMMAND_IDS = {
  selectToolbarMode: "vscodian.pdf.selectToolbarMode",
  cyclePageColors: "vscodian.pdf.cyclePageColors",
} as const;

export const LOOK_UP_COMMAND_IDS = {
  lookUp: "vscodian.pdf.lookUp",
} as const;

export const OUTLINE_COMMAND_IDS = {
  expandOutline: "vscodian.pdf.expandOutline",
  enableOutlineFollowCursor: "vscodian.pdf.enableOutlineFollowCursor",
  disableOutlineFollowCursor: "vscodian.pdf.disableOutlineFollowCursor",
  toggleOutline: "vscodian.pdf.toggleOutline",
  goToOutlineItem: "vscodian.pdf.goToOutlineItem",
} as const;

/**
 * The in-viewer side panel (#867). The title bar shows Show or Hide, whichever
 * the panel is not, so its button reads as a toggle; the palette and keys get
 * Toggle.
 */
export const SIDE_PANEL_COMMAND_IDS = {
  toggleSidePanel: "vscodian.pdf.toggleSidePanel",
  showSidePanel: "vscodian.pdf.showSidePanel",
  hideSidePanel: "vscodian.pdf.hideSidePanel",
} as const;

export const IDE_CONTEXT_COMMAND_IDS = {
  copy: "vscodian.pdf.ideContext.copy",
  send: "vscodian.pdf.ideContext.send",
} as const;

export const AGENT_BRIDGE_COMMAND_IDS = {
  copyLinkForAgent: "vscodian.pdf.copyLinkForAgent",
  copyMcpSetup: "vscodian.pdf.copyMcpSetup",
} as const;

/** The colors with their own item under Copy Link for Notes in Color. */
export const NOTE_LINK_MENU_COLORS = [
  "yellow",
  "red",
  "note",
  "important",
] as const;

export function noteColorCommandId(color: string): string {
  return `vscodian.pdf.copyLinkForNotesColor.${color}`;
}

/** Copy Link for Notes: Markdown a note can follow. Not an agent command, so not in `AGENT_BRIDGE_COMMAND_IDS`. */
export const NOTE_LINK_COMMAND_IDS = {
  copyLinkForNotes: "vscodian.pdf.copyLinkForNotes",
  copyLinkOtherColor: "vscodian.pdf.copyLinkForNotesColor.other",
  addToNote: "vscodian.pdf.addToNote",
} as const;

export const RUNTIME_COMMAND_IDS: readonly string[] = [
  ...Object.values(VIEW_COMMAND_IDS),
  ...Object.values(MARK_COMMAND_IDS),
  ...ANNOTATION_COLOR_COMMAND_IDS.map((command) => command.id),
  ...Object.values(VIEW_CONTROL_COMMAND_IDS),
  OPEN_NATIVE_LINK_COMMAND_ID,
  OPEN_LOCATION_COMMAND_ID,
  ...Object.values(SETTINGS_COMMAND_IDS),
  ...Object.values(ZEN_COMMAND_IDS),
  ...Object.values(HISTORY_COMMAND_IDS),
  ...Object.values(TOOLBAR_COMMAND_IDS),
  ...Object.values(LOOK_UP_COMMAND_IDS),
  ...Object.values(OUTLINE_COMMAND_IDS),
  ...Object.values(SIDE_PANEL_COMMAND_IDS),
  ...Object.values(AGENT_BRIDGE_COMMAND_IDS),
  ...Object.values(NOTE_LINK_COMMAND_IDS),
  ...NOTE_LINK_MENU_COLORS.map(noteColorCommandId),
  ...Object.values(IDE_CONTEXT_COMMAND_IDS),
];

/** Full id for a view-options suffix (`singlePage`, …). Unknown suffixes are not registered. */
export function viewControlCommandId(suffix: string): string {
  const id = (VIEW_CONTROL_COMMAND_IDS as Readonly<Record<string, string>>)[
    suffix
  ];
  if (id === undefined) {
    throw new Error(`Unknown view control command: ${suffix}`);
  }
  return id;
}
