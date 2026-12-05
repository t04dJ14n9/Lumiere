import {
  PANEL_CONTROL_IDS,
  type PanelControlId,
} from "../../../shared/panel-controls";

/**
 * The order of the viewer's status bar entries, and the priorities that
 * keep it.
 *
 * VS Code and Cursor lay right-aligned entries out from the bar's right
 * edge in ascending priority, and wrap whatever does not fit onto a second
 * line that is never shown (`flex-direction: row-reverse; flex-wrap: wrap`).
 * So in a crowded bar the entries with the highest priority, on the left,
 * disappear first, and an entry moves whenever one to its right changes
 * width.
 */
export type StatusBarEntryId = PanelControlId;

/**
 * Left to right: the order of the controls the side panel's strip shows too
 * (`PANEL_CONTROL_IDS`, which says why it is this one).
 */
export const STATUS_BAR_ORDER: readonly StatusBarEntryId[] = PANEL_CONTROL_IDS;

/**
 * The rightmost entry's priority: below what extensions usually give theirs
 * (Cursor's own at 98 to 100.6, most at 0 or more, Prettier's at -1), so
 * the viewer's entries sit right of them and outlast them; far above the
 * notifications bell (`-Number.MAX_VALUE`), which stays rightmost.
 */
const RIGHTMOST_PRIORITY = -100;

/** The priority that puts an entry in its place in `STATUS_BAR_ORDER`. */
export function statusBarPriority(id: StatusBarEntryId): number {
  const fromRight = STATUS_BAR_ORDER.length - 1 - STATUS_BAR_ORDER.indexOf(id);
  return RIGHTMOST_PRIORITY + fromRight;
}
