/**
 * A base can list every file of the vault, tens of thousands of rows, which
 * the page cannot draw at once: a view draws them a page at a time.
 */
import { t } from "@workshop/l10n";
import type {
  BaseEvaluatedGroup,
  BaseEvaluatedView,
} from "../../markdown/bases";
import { wireInteractiveClick } from "./base-links";

export const PAGE_ROWS = 500;

/** A group with only its drawn rows, and how many it has. */
export interface DrawnGroup extends BaseEvaluatedGroup {
  count: number;
}

export type DrawnView = BaseEvaluatedView & { groups: DrawnGroup[] };

/** The view with its first `limit` rows, in the groups they are in. */
export function firstRows(view: BaseEvaluatedView, limit: number): DrawnView {
  let left = limit;
  const groups: DrawnGroup[] = [];
  for (const group of view.groups) {
    if (left <= 0) {
      break;
    }
    const rows = group.rows.slice(0, left);
    left -= rows.length;
    groups.push({ ...group, rows, count: group.rows.length });
  }
  return { ...view, groups };
}

/** How many rows are drawn and a button for more; none when all are. */
export function moreRows(
  doc: Document,
  rows: { drawn: number; total: number },
  showMore: (button: HTMLElement) => void,
): HTMLElement[] {
  if (rows.drawn >= rows.total) {
    return [];
  }
  const footer = doc.createElement("div");
  footer.className = "bases-more";
  const count = doc.createElement("span");
  count.className = "bases-more-count";
  count.textContent = t("{0} of {1} rows shown", rows.drawn, rows.total);
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "bases-more-button";
  button.textContent = t("Show more");
  wireInteractiveClick(button, () => showMore(button));
  footer.append(count, button);
  return [footer];
}

/** Focuses the link of the row drawn at `index`, or else the row itself. */
export function focusRow(view: HTMLElement, index: number): void {
  const row = view.querySelectorAll<HTMLElement>("[data-path]")[index];
  if (!row) {
    return;
  }
  let target = row.querySelector<HTMLElement>("a");
  if (!target) {
    row.tabIndex = -1;
    target = row;
  }
  // The new rows start where the button was: the view stays where it is.
  target.focus({ preventScroll: true });
}
