import type { EditorView } from "@codemirror/view";
import { Facet } from "@codemirror/state";
import type { BlockRenderer } from "../../plugins/livePreview/api";

export const blockRenderers = Facet.define<
  BlockRenderer,
  readonly BlockRenderer[]
>({
  combine: (values) => values,
});

/** Reuse the editor's delegated input handlers and the installed block renderers.
 * In particular, opening a note installs no listeners or observers for chrome. */
export function prepareRenderedActions(view: EditorView, event: Event): void {
  if (
    event.type === "wheel" &&
    !(event as WheelEvent).ctrlKey &&
    !(event as WheelEvent).metaKey
  ) {
    return;
  }
  const target = event.target;
  if (
    target === view.contentDOM ||
    !(typeof Element !== "undefined" && target instanceof Element) ||
    !target.closest(".hybrid-block, .md-inline-render") ||
    !view.contentDOM.contains(target)
  ) {
    return;
  }
  for (const { actions } of view.state.facet(blockRenderers)) {
    if (!actions) {
      continue;
    }
    const surface = target.closest<HTMLElement>(actions.selector);
    if (surface) {
      actions.prepare(surface);
      return;
    }
  }
}
