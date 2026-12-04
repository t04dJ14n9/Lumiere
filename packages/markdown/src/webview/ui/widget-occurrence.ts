import { MapMode, type ChangeDesc } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

// Only an interaction gives a source occurrence an identity. A pooled shell
// keeps that identity even when its source moves or disappears.
let views: WeakMap<EditorView, Map<number, number>> | undefined;
let shells: WeakMap<Element, number> | undefined;
let nextId = 0;

export function widgetOccurrence(
  view: EditorView,
  shell: Element,
  position: number,
  create: boolean,
): number | undefined {
  let positions = views?.get(view);
  let id = positions?.get(position);
  if (id === undefined && create) {
    if (!positions) {
      positions = new Map();
      (views ??= new WeakMap()).set(view, positions);
    }
    id = ++nextId;
    positions.set(position, id);
  }
  if (id !== undefined) {
    (shells ??= new WeakMap()).set(shell, id);
  }
  return id;
}

/** Untouched shells remain interchangeable, but cannot stand in for a
 * touched occurrence: that occurrence's saved state needs a fresh render. */
export function canReuseWidgetShell(
  shell: Element,
  view: EditorView,
  position: number,
): boolean {
  return !shells || shells.get(shell) === views?.get(view)?.get(position);
}

export function moveWidgetOccurrences(
  view: EditorView,
  changes: ChangeDesc,
): void {
  const positions = views?.get(view);
  if (!positions) {
    return;
  }
  const mapped = new Map<number, number>();
  for (const [position, id] of positions) {
    const next = changes.mapPos(position, 1, MapMode.TrackAfter);
    if (next !== null) {
      mapped.set(next, id);
    }
  }
  views?.set(view, mapped);
}

export function forgetWidgetOccurrences(view: EditorView): void {
  views?.delete(view);
}
