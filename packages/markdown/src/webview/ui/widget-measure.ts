import { EditorView } from "@codemirror/view";

/** Before requesting a measure for a resize inside a mounted widget. */
export function invalidateWidgetHeight(element: Element): void {
  // In the pinned CM, findFromDOM recognises the editor root or a CM tile,
  // not an arbitrary descendant of a widget (such as an image or SVG).
  const editor = element.closest<HTMLElement>(".cm-editor");
  const view = editor && EditorView.findFromDOM(editor);
  if (view) {
    mustMeasureLines(view);
  }
}

/**
 * CM 6.43.15 reads drawn line heights only after a redraw or a change to
 * .cm-content's height. A widget resize is neither in a note shorter than
 * the pane (`min-height: 100%`), so clicks below it still hit the old lines.
 * CM has no public invalidation for this; don't downgrade a pending "refresh".
 */
export function mustMeasureLines(view: EditorView): void {
  const state = (
    view as unknown as { viewState?: { mustMeasureContent?: unknown } }
  ).viewState;
  if (state && state.mustMeasureContent === false) {
    state.mustMeasureContent = true;
  }
}
