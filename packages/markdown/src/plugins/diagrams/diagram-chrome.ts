/**
 * Visibility of a rendered Mermaid block's Inspect, Copy and Edit chrome.
 *
 * Hover (and a clicked "selected" state) may show the actions. A typographic
 * selection in surrounding Live Preview text must hide them, even if the
 * pointer is still over the diagram or a button is focused — otherwise the
 * note shows two selections at once. The same rule applies with Vim off or
 * with Vim visual mode; both are a non-empty editor selection outside the
 * diagram.
 */

export const DIAGRAM_SELECTED_CLASS = "md-diagram-selected";
export const EXTERNAL_TEXT_SELECTION_CLASS = "mw-external-text-selection";

/** Whether Inspect, Copy and Edit may be shown for a diagram. */
export function diagramActionChromeVisible(input: {
  hovered: boolean;
  buttonFocusVisible: boolean;
  diagramSelected: boolean;
  externalTextSelection: boolean;
}): boolean {
  if (input.externalTextSelection) {
    return false;
  }
  return input.hovered || input.buttonFocusVisible || input.diagramSelected;
}

/** A non-empty typographic/editor selection that is not inside this diagram. */
export function isExternalTextSelection(input: {
  empty: boolean;
  touchesDiagram: boolean;
}): boolean {
  return !input.empty && !input.touchesDiagram;
}

/** Whether a document range overlaps a diagram's source span. */
export function selectionTouchesDiagram(
  ranges: readonly { from: number; to: number }[],
  diagrams: readonly { from: number; to: number }[],
): boolean {
  return ranges.some((range) =>
    diagrams.some((diagram) => rangesOverlap(range, diagram)),
  );
}

function rangesOverlap(
  a: { from: number; to: number },
  b: { from: number; to: number },
): boolean {
  const aFrom = Math.min(a.from, a.to);
  const aTo = Math.max(a.from, a.to);
  const bFrom = Math.min(b.from, b.to);
  const bTo = Math.max(b.from, b.to);
  if (aFrom === aTo) {
    return aFrom >= bFrom && aFrom <= bTo;
  }
  return aFrom < bTo && aTo > bFrom;
}

/**
 * What a primary press on a diagram (except a native node label)
 * should do to the exclusive selected state.
 */
export type DiagramPressAction = "ignore" | "select" | "select-and-clear-text";

export function diagramPressAction(input: {
  button: number;
  onControl: boolean;
  onNativeSelectableLabel: boolean;
  externalTextSelection: boolean;
}): DiagramPressAction {
  if (input.button !== 0 || input.onNativeSelectableLabel) {
    return "ignore";
  }
  if (input.externalTextSelection) {
    return "select-and-clear-text";
  }
  return input.onControl ? "ignore" : "select";
}

/**
 * Caret after clearing an external typographic selection so the diagram
 * can be selected again. Must not land inside the fence: a caret there
 * reveals Mermaid source.
 */
export function caretAfterClearingExternalSelection(input: {
  head: number;
  diagramFrom: number;
  diagramTo: number;
}): number {
  if (input.head < input.diagramFrom || input.head > input.diagramTo) {
    return input.head;
  }
  return input.diagramFrom > 0 ? input.diagramFrom - 1 : input.diagramTo;
}

/**
 * The next selected-diagram value, following the image-selection rule:
 * an explicit select effect wins; any other selection or document change
 * drops the selected state.
 */
export function nextSelectedDiagram<T>(input: {
  current: T | null;
  /** Present when a select effect was in the transaction. */
  selected?: T | null;
  docChanged: boolean;
  selectionSet: boolean;
}): T | null {
  if ("selected" in input && input.selected !== undefined) {
    return input.selected;
  }
  return input.current && !input.docChanged && !input.selectionSet
    ? input.current
    : null;
}

/** Vim visual and ordinary mouse/keyboard ranges use the same hide rule. */
export function isExternalTextSelectionInEditor(input: {
  empty: boolean;
  touchesDiagram: boolean;
  vimVisual: boolean;
}): boolean {
  void input.vimVisual;
  return isExternalTextSelection(input);
}

/** Keep the rest of a consumed press inert after dispatch restores chrome hit-testing. */
export function createDiagramClickGuard(): {
  beginPress(): void;
  blockPress(event: Event): void;
  onClick(event: Event): void;
} {
  let suppressClick = false;
  return {
    beginPress() {
      // A drag/canceled press may never produce a click.
      suppressClick = false;
    },
    blockPress(event) {
      suppressClick = true;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    onClick(event) {
      if (!suppressClick) {
        return;
      }
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
  };
}
