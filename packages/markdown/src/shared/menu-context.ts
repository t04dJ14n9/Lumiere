import { contributionId } from "./setting-schema";

/**
 * The `data-vscode-context` value for a menu opened now. Shared so the
 * editor and diagrams plugins can stamp the same keys without crossing a
 * plugin boundary.
 */
export function menuContext(
  hasSelection: boolean,
  isOnHeading = false,
): string {
  // webviewSection must travel with hasSelection: the stamp replaces the
  // editor element's attribute, and clicks on scroller chrome / widgets may
  // not sit under contentDOM (where contentAttributes puts webviewSection).
  return JSON.stringify({
    webviewSection: "markdownContent",
    [contributionId("hasSelection")]: hasSelection,
    [contributionId("selectionOnHeading")]: isOnHeading,
  });
}

/**
 * The `data-vscode-context` of the diagram lightbox. Its own section, not the
 * note's: the lightbox is a modal over the note, and the note's items that
 * edit it (Format, Insert) or read the pointer's word (Look Up) would act on
 * what the reader cannot see. Only Copy Link for Agents and Copy Link for
 * Notes also match it. Their selection is always there: with no text selected
 * they refer to the whole diagram (diagrams/inspected-selection.ts).
 */
export function inspectorMenuContext(): string {
  return JSON.stringify({
    webviewSection: "diagramInspector",
    [contributionId("hasSelection")]: true,
  });
}

/**
 * The keys that leave out of the note's menu what acts at the caret, on a
 * link to a file and on a drawn callout, where the caret may be far off: VS
 * Code's own Cut, Copy and Paste, Paste as Plain Text, and the Format,
 * Highlight and Insert submenus (editor-menus.ts).
 */
export const WITHOUT_CARET_ITEMS = {
  [contributionId("hidesCaretItems")]: true,
  preventDefaultContextMenuItems: true,
};
