import {
  Annotation,
  StateEffect,
  StateField,
  Transaction,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";

/** The note gained (`true`) or lost (`false`) the keyboard focus. */
export const setEditorFocus = StateEffect.define<boolean>();

/**
 * Whether the note has the keyboard focus, kept in the state so that block
 * decorations (a state field) can depend on it.
 */
export const editorFocus = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setEditorFocus)) {
        return effect.value;
      }
    }
    return value;
  },
});

/** The reader clicked where the caret already was. */
export const placeCaret = StateEffect.define<null>();

/** The caret counts as not yet placed again. */
export const unplaceCaret = StateEffect.define<null>();

/** A selection put back where it was, set by neither the reader nor a jump. */
export const restoredSelection = Annotation.define<boolean>();

/**
 * Whether the caret was set, or the text changed, since the note opened or
 * was pressed without the focus. Until then it is where it was left, and
 * reveals nothing, as in Obsidian.
 */
export const caretPlaced = StateField.define<boolean>({
  create: () => false,
  update(isPlaced, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(unplaceCaret)) {
        return false;
      }
      if (effect.is(placeCaret)) {
        return true;
      }
    }
    return (
      isPlaced ||
      ((transaction.selection !== undefined || transaction.docChanged) &&
        !transaction.annotation(restoredSelection) &&
        !transaction.annotation(Transaction.remote))
    );
  },
});

/**
 * Whether the caret and selection reveal the source under them. A state that
 * tracks neither focus nor placement (a table cell, a bare test state) does.
 */
export function caretReveals(state: EditorState): boolean {
  return (
    (state.field(editorFocus, false) ?? true) &&
    (state.field(caretPlaced, false) ?? true)
  );
}

/** Whether a press landed on the note's text, not on a control in it. */
function isTextPress(view: EditorView, target: Node): boolean {
  if (target === view.contentDOM) {
    return true;
  }
  return (
    target instanceof Element &&
    target.closest(".cm-line") !== null &&
    target.closest("button, input, summary, a, [data-href]") === null
  );
}

/**
 * What a primary press on the note's content does to where the caret counts as
 * placed, at the press and at its release. Into a note without the focus it
 * forgets where the caret was: the source there must not flash as the focus
 * arrives, and stays hidden if the press sets no caret (a drag over a
 * callout's text). A click in the text places the caret even where it was. A
 * press that set no caret and gave no focus (a Copy button) is undone.
 */
export function pressPlacement(
  view: EditorView,
  event: MouseEvent,
): { press: StateEffect<null>[]; release: () => StateEffect<null>[] } {
  const { target } = event;
  if (
    event.button !== 0 ||
    !(target instanceof Node) ||
    !view.contentDOM.contains(target)
  ) {
    return { press: [], release: () => [] };
  }
  const isUnfocused = view.state.field(editorFocus, false) === false;
  const wasPlaced = view.state.field(caretPlaced, false) ?? false;
  const isText = isTextPress(view, target);
  return {
    press: isUnfocused ? [unplaceCaret.of(null)] : [],
    release: () =>
      isText || (wasPlaced && !hasNoteFocus(view)) ? [placeCaret.of(null)] : [],
  };
}

/** The image inspector: modal, and drawn again it would close. */
const INSPECTOR = "dialog.image-inspector:not(.diagram-inspector)";
/** An image's buttons and the note's own menus. */
const NOTE_CONTROLS = ".embed-actions, .editor-menu";

function hasNoteFocus(view: EditorView): boolean {
  if (view.hasFocus) {
    return true;
  }
  const page = view.dom.ownerDocument;
  const active = page.activeElement;
  // These take the focus without ending the reveal, or giving one.
  const keeps =
    Boolean(active?.closest(INSPECTOR)) ||
    (page.hasFocus() && Boolean(active?.closest(NOTE_CONTROLS)));
  return keeps && (view.state.field(editorFocus, false) ?? false);
}

/** The effects that bring `editorFocus` up to date with the page. */
export function focusChange(view: EditorView): StateEffect<boolean>[] {
  const known = view.state.field(editorFocus, false);
  // A state that does not track the focus has nothing to bring up to date.
  if (known === undefined) {
    return [];
  }
  const hasFocus = hasNoteFocus(view);
  return known === hasFocus ? [] : [setEditorFocus.of(hasFocus)];
}

/**
 * A press on a gutter (a fold arrow, the change bar) would hand the keyboard
 * to the scroller, and the note would be drawn as left. The note keeps it, and
 * the control still gets its click. It takes it where nothing has it: the
 * press has closed the table cell that did.
 */
function keepFocusOnGutterPress(view: EditorView, event: MouseEvent): void {
  const { target } = event;
  if (
    event.button !== 0 ||
    !(target instanceof Element) ||
    !target.closest(".cm-gutters")
  ) {
    return;
  }
  event.preventDefault();
  const { activeElement, body } = view.dom.ownerDocument;
  if (!activeElement || activeElement === body) {
    view.focus();
  }
}

/** In Source mode too, where the gutter holds the line numbers. */
export const gutterKeepsFocus = ViewPlugin.define((view) => {
  const { scrollDOM } = view;
  const press = (event: MouseEvent) => keepFocusOnGutterPress(view, event);
  scrollDOM.addEventListener("mousedown", press);
  return {
    destroy() {
      scrollDOM.removeEventListener("mousedown", press);
    },
  };
});

/**
 * Keeps `editorFocus` with the page. Focus also moves between controls outside
 * the text, which CodeMirror does not report, so this listens to the page.
 */
export const editorFocusTracking: Extension = [
  editorFocus,
  ViewPlugin.define((view) => {
    const page = view.dom.ownerDocument;
    const pageWindow = page.defaultView!;
    let frame: number | undefined;
    // One check a frame, after the events: a widget drawn again hops the
    // focus away and back, and that must not redraw the note.
    const check = () => {
      frame ??= pageWindow.requestAnimationFrame(() => {
        frame = undefined;
        const effects = focusChange(view);
        if (effects.length > 0) {
          view.dispatch({ effects });
        }
      });
    };
    page.addEventListener("focusin", check);
    page.addEventListener("focusout", check);
    // Installed into a note that already has the focus, nothing reports it.
    check();
    return {
      destroy() {
        if (frame !== undefined) {
          pageWindow.cancelAnimationFrame(frame);
        }
        page.removeEventListener("focusin", check);
        page.removeEventListener("focusout", check);
      },
    };
  }),
];
