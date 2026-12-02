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
