import { EditorSelection, StateEffect, StateField } from "@codemirror/state";
import type { EditorState, Extension, SelectionRange } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";
import { isNativeSelectableLabelTarget } from "./block-pointer";
import { caretReveals, focusChange, pressPlacement } from "./editor-focus";
import {
  renderedProseShell,
  renderedSelectionFilter,
  renderedTextSelection,
} from "./rendered-text-selection";
import { uprightSelection } from "./upright-selection";
import {
  currentFindMatch,
  findAllMatches,
  highlightedMatches,
} from "../../shared/note-find";

/**
 * Obsidian keeps a note rendered while the mouse button is down and reveals
 * the source under the selection on release. While a pointer selection is in
 * progress this field holds the selection from before the press, and every
 * reveal test reads it instead of the live selection; CodeMirror still draws
 * the live selection. Vim visual mode uses a separate freeze field the same
 * way, so extending a visual selection does not reflow Live Preview.
 */
const press = StateEffect.define<EditorSelection | null>();

/** Whether the caret revealed when the press began: the press holds that too. */
const pressReveals = StateField.define<boolean | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(press)) {
        return effect.value && caretReveals(tr.startState);
      }
    }
    return value;
  },
});

export const pointerSelection = StateField.define<EditorSelection | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(press)) {
        return effect.value;
      }
    }
    return value && tr.docChanged ? value.map(tr.changes) : value;
  },
  provide: () => pressReveals,
});

/**
 * Whether the caret and selection reveal the source under them: the note has
 * the focus and the caret was placed (`editor-focus.ts`), as of the press
 * while the button is down.
 */
export function caretShowsSource(state: EditorState): boolean {
  return state.field(pressReveals, false) ?? caretReveals(state);
}

/** Whether a pointer selection (mouse drag) is freezing reveal. */
export function isPointerSelecting(state: EditorState): boolean {
  return (state.field(pointerSelection, false) ?? null) !== null;
}

/** Whether `tr` starts or ends a pointer selection. */
export function pointerSelectionToggled(
  startState: EditorState,
  state: EditorState,
): boolean {
  return (
    ((startState.field(pointerSelection, false) ?? null) === null) !==
    ((state.field(pointerSelection, false) ?? null) === null)
  );
}

/**
 * Vim visual mode: freeze reveal at the selection when visual started, so
 * extending the selection (j/k) does not reflow Live Preview under the range
 * and jump the viewport. Cleared when visual ends.
 */
/**
 * The user event of a selection a click on a rendered element makes (a
 * formula, a callout, an embed), so Vim's visual freeze can tell it from a
 * motion.
 */
export const CLICK_SELECT = "select.click";

export const setVisualRevealFreeze =
  StateEffect.define<EditorSelection | null>();

export const visualRevealFreeze = StateField.define<EditorSelection | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setVisualRevealFreeze)) {
        return effect.value;
      }
    }
    return value && tr.docChanged ? value.map(tr.changes) : value;
  },
});

function visualRevealFreezeToggled(
  startState: EditorState,
  state: EditorState,
): boolean {
  return (
    ((startState.field(visualRevealFreeze, false) ?? null) === null) !==
    ((state.field(visualRevealFreeze, false) ?? null) === null)
  );
}

/**
 * Whether a transaction makes the caret start or stop revealing: the note
 * gained or lost the focus, or the caret was first placed.
 */
export function caretRevealToggled(
  startState: EditorState,
  state: EditorState,
): boolean {
  return caretShowsSource(startState) !== caretShowsSource(state);
}

/**
 * Whether a transaction starts or ends any reveal freeze (pointer or Vim
 * visual).
 */
export function revealFreezeToggled(
  startState: EditorState,
  state: EditorState,
): boolean {
  return (
    pointerSelectionToggled(startState, state) ||
    visualRevealFreezeToggled(startState, state)
  );
}

/**
 * Whether what is revealed may differ for a reason other than the selection:
 * the caret starts or stops revealing, a reveal freeze starts or ends, or the
 * find bar highlights other matches. Call sites that rebuild decorations use
 * this.
 */
export function revealMovedWithoutSelection(
  startState: EditorState,
  state: EditorState,
): boolean {
  return (
    caretRevealToggled(startState, state) ||
    revealFreezeToggled(startState, state) ||
    currentFindMatch(startState) !== currentFindMatch(state) ||
    findAllMatches(startState) !== findAllMatches(state)
  );
}

/** Whether any reveal freeze (pointer or Vim visual) is active. */
export function isRevealFrozen(state: EditorState): boolean {
  return (
    (state.field(pointerSelection, false) ?? null) !== null ||
    (state.field(visualRevealFreeze, false) ?? null) !== null
  );
}

/**
 * The ranges that decide what is revealed: the selection, and the matches the
 * find bar highlights, under which Obsidian shows the source too, with or
 * without the note's focus.
 */
export function revealRanges(state: EditorState): readonly SelectionRange[] {
  const selected = revealedSelection(state);
  const found = highlightedMatches(state).map(({ from, to }) =>
    EditorSelection.range(from, to),
  );
  return found.length ? [...selected, ...found] : selected;
}

/**
 * The selection's share of `revealRanges`: none while the caret does not
 * reveal (`caretShowsSource`). A non-empty range that ends exactly at a line
 * start (a whole-line selection, its break included) does not touch that next
 * line, so a fence or widget there stays rendered. Pointer freeze wins over
 * Vim visual freeze; either wins over the live selection so a growing
 * selection does not reflow the note mid-gesture.
 */
export function revealedSelection(
  state: EditorState,
): readonly SelectionRange[] {
  if (!caretShowsSource(state)) {
    return [];
  }
  const { ranges } = uprightSelection(
    state.field(pointerSelection, false) ??
      state.field(visualRevealFreeze, false) ??
      state.selection,
  );
  return ranges.map((range) => {
    if (range.empty || range.to !== state.doc.lineAt(range.to).from) {
      return range;
    }
    const to = range.to - 1;
    return range.head === range.to
      ? EditorSelection.range(range.from, to)
      : EditorSelection.range(to, range.from);
  });
}

/** How long a buttons-up mousemove must last before we treat it as a release. */
export const BUTTON_UP_RELEASE_MS = 50;

/** Cancels a pending buttons-up release without ending the gesture. */
export type GestureEndHandle = {
  cancelPending(): void;
};

/**
 * Calls `end` when a mouse gesture in `doc` ends or is cancelled: a release
 * (which may happen outside the frame and reach only the window), pointer
 * cancellation, window blur, or a sustained move with the left button up.
 * A brief buttons===0 flicker (common on remote desktop during fast drags)
 * must not thaw reveal mid-gesture. The line-number drag and the reveal
 * freeze share this so their lifecycles agree.
 *
 * When `isActive` is provided, buttons-up release is scheduled only while the
 * gesture is active (so idle hover cannot arm a timer that outlives a later
 * press). Call `cancelPending()` when a newer press starts so any in-flight
 * buttons-up timer from the previous gesture cannot fire.
 */
export function onGestureEnd(
  doc: Document,
  end: () => void,
  signal: AbortSignal,
  isActive?: () => boolean,
): GestureEndHandle {
  let buttonUpTimer: ReturnType<typeof setTimeout> | undefined;
  const clearButtonUp = () => {
    if (buttonUpTimer !== undefined) {
      clearTimeout(buttonUpTimer);
      buttonUpTimer = undefined;
    }
  };
  const release = () => {
    clearButtonUp();
    end();
  };
  signal.addEventListener("abort", clearButtonUp);
  for (const target of [doc, doc.defaultView]) {
    for (const type of ["mouseup", "pointerup", "pointercancel"]) {
      target?.addEventListener(type, release, { capture: true, signal });
    }
  }
  doc.defaultView?.addEventListener("blur", release, { signal });
  doc.addEventListener(
    "mousemove",
    (event) => {
      if ((event.buttons & 1) !== 0) {
        clearButtonUp();
        return;
      }
      if (isActive && !isActive()) {
        clearButtonUp();
        return;
      }
      if (buttonUpTimer !== undefined) {
        return;
      }
      buttonUpTimer = setTimeout(release, BUTTON_UP_RELEASE_MS);
    },
    { capture: true, signal },
  );
  return { cancelPending: clearButtonUp };
}

/**
 * Whether a primary mousedown should start (or refresh) the reveal freeze.
 * Native Mermaid SVG label drags must not freeze: thaw dispatches a
 * transaction that runs CodeMirror `updateSelection()` and clears the
 * browser's label selection. An already-frozen field does not block: a new
 * editor-selection press must own the freeze and invalidate earlier release
 * timers rather than return solely because a previous gesture is still frozen.
 */
export function shouldStartPointerFreeze(input: {
  button: number;
  nativeSelectableLabel: boolean;
}): boolean {
  return input.button === 0 && !input.nativeSelectableLabel;
}

/**
 * Whether a deferred thaw scheduled for `scheduledGeneration` should still
 * clear the freeze. Stale callbacks from an earlier gesture (or idle time)
 * must not thaw a newer press.
 */
export function shouldApplyDeferredThaw(input: {
  scheduledGeneration: number;
  currentGeneration: number;
  stillFrozen: boolean;
  aborted: boolean;
  connected: boolean;
}): boolean {
  return (
    !input.aborted &&
    input.connected &&
    input.stillFrozen &&
    input.scheduledGeneration === input.currentGeneration
  );
}

/** Start or end the pointer reveal freeze, including a completed widget click. */
export function setPointerSelection(
  value: EditorSelection | null,
): ReturnType<typeof press.of> {
  return press.of(value);
}

/**
 * Mermaid labels and a callout's prose select as text: CodeMirror does not
 * drive that selection, so a press on them has nothing to freeze.
 */
function pressStartsFreeze(event: MouseEvent): boolean {
  return shouldStartPointerFreeze({
    button: event.button,
    nativeSelectableLabel:
      isNativeSelectableLabelTarget(event.target) ||
      renderedProseShell(event.target) !== null,
  });
}

/**
 * Starts the freeze for a press and returns what its release does to the
 * caret's placement; undefined when the press freezes nothing.
 */
function freezeOnPress(view: EditorView, event: MouseEvent) {
  const placement = pressPlacement(view, event);
  if (!pressStartsFreeze(event)) {
    if (placement.press.length > 0) {
      view.dispatch({ effects: placement.press });
      // Nothing is frozen, so nothing thaws: settle the placement on release.
      const settle = () => {
        const effects = placement.release();
        if (effects.length > 0) {
          view.dispatch({ effects });
        }
      };
      view.dom.ownerDocument.addEventListener("mouseup", settle, {
        once: true,
      });
    }
    return undefined;
  }
  view.dispatch({
    effects: [press.of(view.state.selection), ...placement.press],
  });
  return placement.release;
}

export const pointerSelectionTracking: Extension = [
  pointerSelection,
  renderedTextSelection,
  renderedSelectionFilter,
  ViewPlugin.define((view: EditorView) => {
    const events = new AbortController();
    const doc = view.dom.ownerDocument;
    // Each primary editor-selection press owns a generation. Buttons-up and
    // deferred-thaw callbacks capture it and no-op if a newer press has begun.
    let gestureGeneration = 0;
    // pointerup can fire before mouseup in the same turn; a microtask would
    // thaw (and possibly reveal/destroy the widget) before click-to-edit's
    // mouseup. setTimeout(0) runs after that mouseup.
    let thawTimer: ReturnType<typeof setTimeout> | undefined;
    const clearThaw = () => {
      if (thawTimer !== undefined) {
        clearTimeout(thawTimer);
        thawTimer = undefined;
      }
    };
    events.signal.addEventListener("abort", clearThaw);
    let onRelease: ReturnType<typeof pressPlacement>["release"] = () => [];
    const release = () => {
      if (
        !view.state.field(pointerSelection, false) ||
        thawTimer !== undefined
      ) {
        return;
      }
      const scheduledGeneration = gestureGeneration;
      thawTimer = setTimeout(() => {
        thawTimer = undefined;
        if (
          !shouldApplyDeferredThaw({
            scheduledGeneration,
            currentGeneration: gestureGeneration,
            stillFrozen: Boolean(view.state.field(pointerSelection, false)),
            aborted: events.signal.aborted,
            connected: view.dom.isConnected,
          })
        ) {
          return;
        }
        // With the focus as it is now, so the note is drawn once.
        view.dispatch({
          effects: [press.of(null), ...focusChange(view), ...onRelease()],
        });
      }, 0);
    };
    const gestureEnd = onGestureEnd(doc, release, events.signal, () =>
      isPointerSelecting(view.state),
    );
    view.dom.addEventListener(
      "mousedown",
      (event) => {
        const release = freezeOnPress(view, event);
        if (!release) {
          return;
        }
        // Invalidate idle buttons-up and deferred thaw from an earlier gesture
        // as this press takes ownership of the freeze.
        gestureEnd.cancelPending();
        clearThaw();
        gestureGeneration += 1;
        onRelease = release;
      },
      { capture: true, signal: events.signal },
    );
    return { destroy: () => events.abort() };
  }),
];
