import { placePropertyRows } from "./rows";
import { frontmatter } from "../../markdown/properties";
import { renderProperties } from "./sheet-html";
import type { PropertyContext } from "./context";
import { sanitize } from "./sanitize";
import { bindPropertyFields } from "./fields";
import { bindPropertyLists } from "./lists";
import { bindPropertyControls } from "./controls";
import { applyPropertyCollapse } from "./form";
import { inputText } from "./value-input";
import { codeScrollTop, scrollCode } from "./code-box";

const renderedRows = new WeakMap<HTMLElement, string>();

export function rememberPropertyRows(container: HTMLElement): void {
  for (const row of container.querySelectorAll<HTMLElement>(
    "[data-property-row]",
  )) {
    renderedRows.set(row, row.outerHTML);
  }
}

/** Keep the actual active input connected, including during composition. */
export function reconcileProperties(
  container: HTMLElement,
  source: string,
  context: PropertyContext,
): boolean {
  const panel = container.querySelector<HTMLElement>(":scope > .properties");
  const header = frontmatter(source);
  if (!panel || header?.error) {
    return false;
  }
  const nextRows = nextPropertyRows(source, context);
  const list = panel.querySelector<HTMLElement>(".metadata-properties")!;
  const active = panel.contains(document.activeElement)
    ? document.activeElement
    : null;
  const activeRow = active?.closest<HTMLElement>("[data-property-row]");
  const nextActiveRow = nextRows.find(
    (row) => row.dataset.propertyRow === activeRow?.dataset.propertyRow,
  );
  const keep =
    activeRow && nextActiveRow && keepInput(active, nextActiveRow)
      ? activeRow
      : undefined;

  const scrolled = new Map<HTMLElement, number>();
  const rows = reconcileRows({ list, nextRows, keep, active, scrolled });
  drawOnceLeft(keep, () => reconcileProperties(container, source, context));
  const pending = [
    ...list.querySelectorAll<HTMLElement>("[data-property-new]"),
  ];
  const focusedPending = pending.find((row) => row.contains(active));
  placePropertyRows(list, [...rows, ...pending], keep ?? focusedPending);
  applyPropertyCollapse(panel, context.propertyEditor?.collapsed?.() ?? false);
  bindPropertyFields(container, source, context);
  bindPropertyLists(container, source, context);
  bindPropertyControls(container, source, context);
  context.bindRenderedProperties?.(container);
  scrolled.forEach((top, row) => scrollCode(row, top));

  restoreReplacedFocus(active, activeRow, rows);
  return true;
}

/** Markup for a property sheet, including plugin renderers on the first paint. */
export function propertyMarkup(
  source: string,
  context: PropertyContext,
  allowEmpty: boolean,
): string {
  const listPreviewCount = context.listPreviewCount?.();
  const dates = context.datePreferences?.();
  const expandedLists = context.expandedLists?.();
  return renderProperties(source, context.propertyEditor?.types?.(), {
    ...rowState(context.propertyEditor),
    collapsed: context.propertyEditor?.collapsed?.() ?? false,
    allowEmpty,
    ...(dates && { dates }),
    ...(listPreviewCount !== undefined ? { listPreviewCount } : {}),
    ...(expandedLists ? { expandedLists } : {}),
    ...(context.renderProperty ? { renderValue: context.renderProperty } : {}),
  });
}

/** What the editor knows about rows beyond their types. */
function rowState(editor: PropertyContext["propertyEditor"]) {
  const { showsAssigned, inferredTypes } = editor ?? {};
  return {
    ...(showsAssigned && { showsAssigned }),
    ...(inferredTypes && { inferredTypes: inferredTypes() }),
  };
}

function nextPropertyRows(
  source: string,
  context: PropertyContext,
): HTMLElement[] {
  const fresh = document.createElement("div");
  fresh.innerHTML = sanitize(propertyMarkup(source, context, true));
  return [...fresh.querySelectorAll<HTMLElement>("[data-property-row]")];
}

function keepInput(active: Element | null, row: HTMLElement): boolean {
  if (!(active instanceof HTMLElement)) {
    return false;
  }
  // A date field still in use keeps its row, a save of its own value
  // included: redrawing it would take focus from the segment.
  if (active.closest<HTMLElement>("[data-date-field]")?.dataset.dateVisiting) {
    return true;
  }
  return !active.dataset.propertyCommitting && keepsDraft(active, row);
}

/** Whether the focused control holds what a redraw would lose. */
function keepsDraft(active: HTMLElement, row: HTMLElement): boolean {
  if (active.hasAttribute("data-property-name")) {
    return true;
  }
  if (active.hasAttribute("data-property-input")) {
    if (!active.dataset.propertyEditing) {
      return false;
    }
    const replacement = row.querySelector<HTMLElement>(
      "[data-property-input], [data-property-json]",
    );
    return (
      replacement?.dataset.propertyKind === active.dataset.propertyKind ||
      (active.tagName === "TEXTAREA" &&
        replacement?.dataset.propertyJson !== undefined) ||
      !!active.dataset.propertyDirty
    );
  }
  // Keep list add-input / chip drafts while typing; pills and remove × re-render.
  return (
    !!active.closest("[data-property-list]") &&
    (active.hasAttribute("data-property-list-input") ||
      active.hasAttribute("data-property-chip-edit")) &&
    (!!inputText(active) || !!active.dataset.propertyEditing)
  );
}

function replacementFocus(active: Element, row: HTMLElement): HTMLElement {
  if (
    active instanceof HTMLElement &&
    active.hasAttribute("data-property-chip")
  ) {
    return (
      row.querySelector<HTMLElement>(
        `[data-property-chip="${active.dataset.propertyChip}"]`,
      ) ?? row
    );
  }
  if (active instanceof HTMLElement) {
    if (active.hasAttribute("data-property-chip-edit")) {
      return (
        row.querySelector<HTMLElement>(
          `[data-property-chip="${active.dataset.propertyChipEdit}"]`,
        ) ?? row
      );
    }
    if (active.hasAttribute("data-property-name")) {
      return row.querySelector<HTMLInputElement>("[data-property-name]") ?? row;
    }
    if (active.closest("[data-property-list]")) {
      return (
        row.querySelector<HTMLElement>("[data-property-list-input]") ?? row
      );
    }
  }
  return row;
}

function reconcileRows(options: {
  list: HTMLElement;
  nextRows: HTMLElement[];
  keep: HTMLElement | undefined;
  active: Element | null;
  /** Filled with where a redrawn row's code was scrolled to. */
  scrolled: Map<HTMLElement, number>;
}): HTMLElement[] {
  const { list, nextRows, keep, active, scrolled } = options;
  const existing = new Map(
    [...list.children].map((row) => [
      (row as HTMLElement).dataset.propertyRow,
      row as HTMLElement,
    ]),
  );
  return nextRows.map((row) => {
    const previous = existing.get(row.dataset.propertyRow);
    const html = row.outerHTML;
    if (keep && previous === keep) {
      if (
        active instanceof HTMLInputElement &&
        active.hasAttribute("data-property-name") &&
        renderedRows.get(keep) !== html
      ) {
        keep
          .querySelector(".metadata-property-value")!
          .replaceWith(row.querySelector(".metadata-property-value")!);
        keep.querySelector(".metadata-property-warning-icon")?.remove();
        const warning = row.querySelector(".metadata-property-warning-icon");
        if (warning) {
          keep.append(warning);
        }
        const type = keep.querySelector<HTMLButtonElement>(
          "button[data-property-type]",
        )!;
        const nextType = row.querySelector<HTMLButtonElement>(
          "button[data-property-type]",
        )!;
        type.innerHTML = nextType.innerHTML;
        type.title = nextType.title;
        type.setAttribute("aria-label", nextType.getAttribute("aria-label")!);
        renderedRows.set(keep, html);
      } else if (
        keep.querySelector("[data-date-field]") &&
        renderedRows.get(keep) !== html
      ) {
        // No longer what it was drawn from: a note put back to that must not
        // pass for the edited row.
        renderedRows.delete(keep);
      }
      return keep;
    }
    if (previous && renderedRows.get(previous) === html) {
      return previous;
    }
    const top = previous ? codeScrollTop(previous) : 0;
    if (top > 0) {
      scrolled.set(row, top);
    }
    renderedRows.set(row, html);
    return row;
  });
}

/**
 * A date row in use outlives a redraw that would change it, and leaving its
 * field may write nothing that would bring another.
 */
function drawOnceLeft(row: HTMLElement | undefined, draw: () => void): void {
  // Only such a row is kept with nothing to say what it was drawn from.
  if (!row || renderedRows.has(row)) {
    return;
  }
  const field = row.querySelector<HTMLElement>("[data-date-field]")!;
  // A property, so that only the latest drawing is kept.
  field.onblur = () => {
    field.onblur = null;
    // Once focus has arrived: Enter is still on its way to this row. A draft
    // that was refused stays to be fixed.
    queueMicrotask(() => {
      if (field.isConnected && !field.dataset.propertyDirty) {
        draw();
      }
    });
  };
}

function restoreReplacedFocus(
  active: Element | null,
  activeRow: HTMLElement | null | undefined,
  rows: HTMLElement[],
): void {
  const updatedActiveRow = rows.find(
    (row) => row.dataset.propertyRow === activeRow?.dataset.propertyRow,
  );
  if (active && !active.isConnected && updatedActiveRow) {
    const target = replacementFocus(active, updatedActiveRow);
    queueMicrotask(() => {
      const focused = document.activeElement;
      if (
        target.isConnected &&
        (focused === document.body || focused?.classList.contains("cm-content"))
      ) {
        target.focus({ preventScroll: true });
      }
    });
  }
}
