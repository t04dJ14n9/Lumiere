/**
 * The submenus of a note's right-click menu, which group its items as
 * Obsidian's editor menu does. A plugin's `webview/context` item names the
 * submenu it belongs in; the generator contributes each submenu some plugin
 * fills (VS Code's `contributes.submenus`). VS Code hides a submenu while
 * none of its items shows.
 *
 * `hiddenBy` names the menu context keys that leave a submenu out, as in
 * Obsidian: Format on any link; all three where nothing may act at the caret
 * (`WITHOUT_CARET_ITEMS`: a link to a file, a drawn callout).
 */
export const EDITOR_SUBMENUS = {
  format: {
    label: "Format",
    group: "formatting@1",
    hiddenBy: ["onLink", "hidesCaretItems"],
  },
  highlight: {
    label: "Highlight",
    group: "formatting@2",
    hiddenBy: ["onLink", "hidesCaretItems"],
  },
  insert: {
    label: "Insert",
    group: "formatting@3",
    hiddenBy: ["hidesCaretItems"],
  },
} as const;

export type EditorSubmenu = keyof typeof EDITOR_SUBMENUS;
