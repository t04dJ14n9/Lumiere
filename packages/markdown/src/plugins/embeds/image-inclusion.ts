import { EditorView } from "@codemirror/view";
import { widgetOccurrence } from "../../webview/ui/widget-occurrence";
import { embedDrawnAt, IMAGE_AFTER_SOURCE } from "./image-anchor";

/** In an embedded note, count its own resource placeholders, not the children
 * of other transclusions (which may not have finished loading yet). */
function resourcePath(root: Element, image: HTMLImageElement) {
  const path: [string | undefined, number][] = [];
  let resource = image.closest<HTMLElement>("[data-resource]");
  while (resource && root.contains(resource)) {
    const parent: HTMLElement | null | undefined =
      resource.parentElement?.closest<HTMLElement>("[data-resource]");
    const scope = parent && root.contains(parent) ? parent : root;
    let occurrence = 0;
    for (const peer of scope.querySelectorAll<HTMLElement>("[data-resource]")) {
      if (peer === resource) {
        break;
      }
      if (
        peer.dataset.resource === resource.dataset.resource &&
        peer.parentElement?.closest("[data-resource]") === parent
      ) {
        occurrence++;
      }
    }
    path.push([resource.dataset.resource, occurrence]);
    resource = parent ?? null;
  }
  return path;
}

function widgetStart(view: EditorView, widget: Element): number {
  const at = view.posAtDOM(widget);
  if (widget.classList.contains(IMAGE_AFTER_SOURCE)) {
    return (
      embedDrawnAt(view.state, at, { isBlock: false, isAfterSource: true })
        ?.from ?? at
    );
  }
  if (
    widget.classList.contains("hybrid-embed") &&
    at === view.state.doc.lineAt(at).to
  ) {
    // A block drawn below its revealed source reports the end. Use the
    // image's start, not the start of its line (which may have a list marker).
    return (
      embedDrawnAt(view.state, at, { isBlock: true, isAfterSource: true })
        ?.from ?? at
    );
  }
  return at;
}

/**
 * A zoom belongs to the source occurrence, not the resource URI. Its outer
 * widget anchor follows edits above it. Within the widget, a table cell and
 * the resource path distinguish identical links, including nested notes.
 * The authored dimensions are part of the key: a resized inclusion must not
 * restore a pixel measurement from before the edit.
 */
export function imageInclusionKey(
  image: HTMLImageElement,
  create = true,
): string | undefined {
  const widget = image.closest(".md-inline-render, .hybrid-block");
  const content = widget?.closest<HTMLElement>(".cm-content");
  const view = content && EditorView.findFromDOM(content);
  if (!widget || !view || !view.contentDOM.contains(widget)) {
    return undefined;
  }
  const anchor = widgetOccurrence(
    view,
    widget,
    widgetStart(view, widget),
    create,
  );
  if (anchor === undefined) {
    return undefined;
  }
  const cell = image.closest<HTMLElement>("td[data-row], th[data-row]");
  return JSON.stringify([
    anchor,
    cell?.dataset.row,
    cell?.dataset.column,
    resourcePath(cell ?? widget, image),
    image.getAttribute("width"),
    image.getAttribute("height"),
  ]);
}
