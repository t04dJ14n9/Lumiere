/**
 * Where the viewer's controls are (setting `vscodian.pdf.toolbar.mode`):
 *   chrome  VS Code status bar (and Settings / command palette)
 *   none    no status-bar PDF entries; keyboard, menus and commands only
 */
export type ToolbarMode = "chrome" | "none";
const DEFAULT_TOOLBAR_MODE: ToolbarMode = "chrome";

/** The toolbar settings the viewer needs. */
export interface ToolbarSettings {
  mode: ToolbarMode;
}

export const DEFAULT_TOOLBAR_SETTINGS: ToolbarSettings = {
  mode: DEFAULT_TOOLBAR_MODE,
};

/** A setting's value as a mode; anything unknown is the default. */
export function parseToolbarMode(value: unknown): ToolbarMode {
  return value === "none" ? "none" : DEFAULT_TOOLBAR_MODE;
}

/** Toolbar settings from a message, with defaults for anything malformed. */
export function parseToolbarSettings(value: unknown): ToolbarSettings {
  const settings =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return { mode: parseToolbarMode(settings.mode) };
}

/**
 * Whether the status bar shows history, page, zoom and find buttons besides
 * the page and zoom (setting `vscodian.pdf.toolbar.statusBarButtons`). The
 * editor title bar keeps every PDF action in its "…" menu, in VS Code as in
 * Cursor, so the status bar is the only place the buttons are in view:
 * `auto` shows them.
 */
export function showStatusBarButtons(setting: unknown): boolean {
  return setting !== "never";
}
