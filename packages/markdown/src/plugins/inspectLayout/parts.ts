/**
 * The parts of the window an Inspect view takes room from, and the VS Code
 * commands for each. Only these commands ever run (Zen Mode is not one: it
 * has no command that enters it, only one that toggles it, and it makes the
 * editor full screen and centred).
 */
export interface LayoutPart {
  readonly id: "sideBar" | "auxiliaryBar" | "panel";
  /** Closes the part; does nothing when it is closed. */
  readonly close: string;
  /** Toggles the part: opens it when closed, closes it when open. */
  readonly reopen: string;
  /** Opens the part when it is closed and does nothing when it is open (it also focuses it). */
  readonly open: string;
}

export const LAYOUT_PARTS: readonly LayoutPart[] = [
  {
    id: "sideBar",
    close: "workbench.action.closeSidebar",
    reopen: "workbench.action.toggleSidebarVisibility",
    open: "workbench.action.focusSideBar",
  },
  {
    id: "auxiliaryBar",
    close: "workbench.action.closeAuxiliaryBar",
    reopen: "workbench.action.toggleAuxiliaryBar",
    open: "workbench.action.focusAuxiliaryBar",
  },
  {
    id: "panel",
    close: "workbench.action.closePanel",
    reopen: "workbench.action.togglePanel",
    open: "workbench.action.focusPanel",
  },
];

/**
 * Opening the secondary side bar or the panel focuses it, so after a reopen
 * the focus goes back to the editor the reader was in.
 */
export const FOCUS_EDITOR = "workbench.action.focusActiveEditorGroup";
