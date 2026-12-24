import { EditorSelection } from "@codemirror/state";
import type { EditorState } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import type { MouseSelectionStyle, ViewUpdate } from "@codemirror/view";
import { CLICK_DRAG_PX, latchClickDrag } from "../../webview/ui/block-pointer";
import { prepareRenderedActions } from "../../webview/ui/rendered-interaction";
import { hybridInline } from "./inline-plugin";
import { outsideMarks, takeHiddenMarks } from "./hidden-marks";

/**
 * Map a screen point to a document offset via the browser caret API.
 * More accurate than CodeMirror's `posAtCoords` for soft-wrapped CJK / wide
 * glyphs when the line also carries Live Preview hide decorations.
 */
export function domCaretPosition(
  view: EditorView,
  point: { clientX: number; clientY: number },
): number | undefined {
  const doc = view.contentDOM.ownerDocument;
  const caret = doc.caretRangeFromPoint?.(point.clientX, point.clientY);
  if (!caret || !view.contentDOM.contains(caret.startContainer)) {
    return undefined;
  }
  if (isOutsideBlock(caret.startContainer, point.clientY)) {
    return undefined;
  }
  try {
    return view.posAtDOM(caret.startContainer, caret.startOffset);
  } catch {
    return undefined;
  }
}

/**
 * Above or below a rendered block the browser answers with the start of the
 * block, on its own source line, which would put the caret before an embed.
 */
function isOutsideBlock(node: Node, clientY: number): boolean {
  if (node.nodeType !== 1) {
    return false;
  }
  const box = (node as Element)
    .closest(".hybrid-block")
    ?.getBoundingClientRect();
  return box !== undefined && (clientY < box.top || clientY > box.bottom);
}

/** Whether a settled pointer click should adopt the browser caret offset. */
export function shouldCorrectPointerClick(input: {
  empty: boolean;
  dragged: boolean;
  domPos: number | undefined;
  selectionHead: number;
  sameLine: boolean;
}): boolean {
  return (
    input.empty &&
    !input.dragged &&
    input.domPos !== undefined &&
    input.sameLine &&
    input.domPos !== input.selectionHead
  );
}

/** Candidate captured from a select.pointer update during an active press. */
export type PointerClickCandidate = {
  readonly head: number;
  readonly domPos: number;
  readonly sameLine: boolean;
  /** Doc identity at record time; skip correction if the doc object changed. */
  readonly doc: { readonly length: number };
};

/**
 * Whether a completed (button-up) gesture should adopt the DOM caret.
 * Correction must not run on the initial mousedown select.pointer — CM's
 * mouse-selection still owns that uncorrected anchor for a later drag.
 */
export function shouldApplySettledPointerCorrection(input: {
  dragged: boolean;
  candidate: PointerClickCandidate | null | undefined;
  currentEmpty: boolean;
  currentHead: number;
  currentDoc: { readonly length: number };
}): boolean {
  const { candidate } = input;
  if (
    input.dragged ||
    !candidate ||
    // Intervening edit: head may be numerically unchanged while domPos is stale.
    input.currentDoc !== candidate.doc ||
    !shouldCorrectPointerClick({
      empty: true,
      dragged: false,
      domPos: candidate.domPos,
      selectionHead: candidate.head,
      sameLine: candidate.sameLine,
    })
  ) {
    return false;
  }
  // Already at the DOM offset, or another owner (e.g. Mermaid fence restore)
  // moved the selection away from the CM click head.
  if (input.currentHead === candidate.domPos) {
    return false;
  }
  return input.currentEmpty && input.currentHead === candidate.head;
}

/** Where a click at `at` puts the caret, past the marks hidden as drawn now. */
function clickTarget(view: EditorView, at: number): number {
  const drawn = view.plugin(hybridInline)?.decorations;
  return drawn ? outsideMarks(view.state, drawn, at) : at;
}

type Press = {
  x: number;
  y: number;
  dragged: boolean;
  /** Shift was held: the press stretches the selection to where it lands. */
  extends: boolean;
  /** A drag or a Shift-click selected text. */
  selected?: boolean;
  /** CM head / DOM caret from select.pointer; applied only after release. */
  candidate: PointerClickCandidate | null;
};

/**
 * After a plain click settles (button up, never dragged), if CodeMirror's
 * selection head disagrees with `caretRangeFromPoint` on the same source
 * line, adopt the browser offset. Does not correct on the initial mousedown
 * select.pointer — that would leave CM's drag-selection anchor uncorrected.
 * Skips cross-line jumps (widgets / gutters) and yields when another
 * selection owner has already moved the caret.
 */
class ClickPositionSync {
  private press: Press | null = null;
  private lastHover?: EventTarget | null;
  private readonly doc: Document;

  constructor(private readonly view: EditorView) {
    this.doc = view.dom.ownerDocument;
    view.dom.addEventListener("mousedown", this.onDown, true);
    this.doc.addEventListener("mousemove", this.onMove, true);
    this.doc.addEventListener("mouseup", this.onUp, true);
  }

  private readonly onDown = (event: MouseEvent): void => {
    this.press =
      event.button === 0
        ? {
            x: event.clientX,
            y: event.clientY,
            dragged: false,
            extends: event.shiftKey,
            candidate: null,
          }
        : null;
  };

  private readonly onMove = (event: MouseEvent): void => {
    if (this.press) {
      latchClickDrag(this.press, event.clientX, event.clientY, CLICK_DRAG_PX);
    } else if (this.lastHover !== event.target) {
      this.lastHover = event.target;
      prepareRenderedActions(this.view, event);
    }
  };

  private readonly onUp = (): void => {
    const active = this.press;
    // Clear after the microtask so a same-turn select.pointer can still record
    // a candidate, then apply only once the gesture is known to be a click.
    queueMicrotask(() => {
      this.press = null;
      if (!active || !this.view.dom.isConnected) {
        return;
      }
      if (active.selected) {
        this.takeSelectedMarks();
      }
      this.applySettledCorrection(active);
    });
  };

  /** Still drawn as at the press: the release has not revealed anything yet. */
  private takeSelectedMarks(): void {
    const { state } = this.view;
    const drawn = this.view.plugin(hybridInline)?.decorations;
    const { main, ranges } = state.selection;
    if (!drawn || ranges.length > 1) {
      return;
    }
    const taken = takeHiddenMarks(state, drawn, main);
    if (taken.from !== main.from || taken.to !== main.to) {
      this.view.dispatch({
        selection: EditorSelection.create([taken]),
        userEvent: "select",
      });
    }
  }

  private applySettledCorrection(active: Press): void {
    const selection = this.view.state.selection.main;
    if (
      !active.candidate ||
      !shouldApplySettledPointerCorrection({
        dragged: active.dragged,
        candidate: active.candidate,
        currentEmpty: selection.empty,
        currentHead: selection.head,
        currentDoc: this.view.state.doc,
      })
    ) {
      return;
    }
    const { domPos } = active.candidate;
    this.view.dispatch({
      selection: EditorSelection.cursor(
        domPos,
        rowSide(this.view, domPos, active.y),
      ),
      scrollIntoView: false,
    });
  }

  update(update: ViewUpdate): void {
    const active = this.press;
    if (
      !active ||
      !update.selectionSet ||
      !update.transactions.some((tr) => tr.isUserEvent("select.pointer"))
    ) {
      return;
    }
    const { empty } = update.state.selection.main;
    if (active.dragged || (active.extends && !empty)) {
      active.selected = true;
      return;
    }
    // Record only — never dispatch here. CM mouse-selection still owns the
    // mousedown anchor until release; correcting early makes a later drag
    // snap back to the uncorrected offset.
    active.candidate = this.recordCandidate(update.state, active);
  }

  private recordCandidate(
    state: EditorState,
    active: Press,
  ): PointerClickCandidate | null {
    if (!state.selection.main.empty) {
      return null;
    }
    const head = state.selection.main.head;
    const landed = domCaretPosition(this.view, {
      clientX: active.x,
      clientY: active.y,
    });
    if (landed === undefined) {
      return null;
    }
    const domPos = clickTarget(this.view, landed);
    const sameLine =
      state.doc.lineAt(domPos).number === state.doc.lineAt(head).number;
    return { head, domPos, sameLine, doc: state.doc };
  }

  destroy(): void {
    this.view.dom.removeEventListener("mousedown", this.onDown, true);
    this.doc.removeEventListener("mousemove", this.onMove, true);
    this.doc.removeEventListener("mouseup", this.onUp, true);
  }
}

export const clickPositionSync = ViewPlugin.fromClass(ClickPositionSync);

/**
 * The side of `pos` drawn on the row at `clientY`. At a wrap point one offset
 * ends a row and starts the next, and only the caret's side tells them apart.
 */
function rowSide(view: EditorView, pos: number, clientY: number): -1 | 1 {
  const after = view.coordsAtPos(pos, 1);
  return after && clientY >= after.top && clientY <= after.bottom ? 1 : -1;
}

/**
 * Where a press or drag lands: the browser caret's offset when it is on the
 * same source line as CodeMirror's, else CodeMirror's. On a wrapped line whose
 * hidden markers are empty widgets (a heading with inline code), `posAtCoords`
 * can answer a point on the line's other visual row.
 */
function pointerPosition(
  view: EditorView,
  event: { clientX: number; clientY: number },
): { pos: number; assoc: -1 | 1 } {
  const fallback = view.posAndSideAtCoords(
    { x: event.clientX, y: event.clientY },
    false,
  );
  const domPos = domCaretPosition(view, event);
  const { doc } = view.state;
  if (
    domPos === undefined ||
    domPos === fallback.pos ||
    doc.lineAt(domPos).number !== doc.lineAt(fallback.pos).number
  ) {
    return fallback;
  }
  return { pos: domPos, assoc: rowSide(view, domPos, event.clientY) };
}

/**
 * A plain press and its drag select from where the press landed, by the same
 * rule as a settled click (`ClickPositionSync`): otherwise a drag started at a
 * heading's first glyph could start rows away. Double clicks, modifiers and
 * other buttons keep CodeMirror's own styles.
 */
export const pointerDragPosition = EditorView.mouseSelectionStyle.of(
  (view, event): MouseSelectionStyle | null => {
    if (
      event.button !== 0 ||
      event.detail > 1 ||
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey
    ) {
      return null;
    }
    let anchor = pointerPosition(view, event).pos;
    return {
      get: (current) => {
        const { pos, assoc } = pointerPosition(view, current);
        return EditorSelection.create([
          pos === anchor
            ? EditorSelection.cursor(clickTarget(view, pos), assoc)
            : EditorSelection.range(anchor, pos),
        ]);
      },
      update: (update) => {
        if (update.docChanged) {
          anchor = update.changes.mapPos(anchor);
        }
      },
    };
  },
);
