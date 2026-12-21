import type { Disposer } from "@workshop/core";

/**
 * An Inspect view (a dialog over a diagram or an image) says it opened and
 * closed through these events on the page's document, so the dialogs need no
 * RPC of their own and the inspectLayout plugin hears them wherever the
 * dialog was built. `detail` is the view, which tells two apart.
 */
export const INSPECT_VIEW_OPENED = "vscodian:inspect-view-opened";
export const INSPECT_VIEW_CLOSED = "vscodian:inspect-view-closed";

/**
 * Announces that `view` opened. Returns what announces it closed; calling it
 * again does nothing. A page without a document (a unit test's) says
 * nothing.
 */
export function announceInspectView(view: object): () => void {
  const announce = (type: string) => {
    if (typeof document === "undefined") {
      return;
    }
    // The document's own event class: the page's, even if the script is not.
    const Announcement = document.defaultView?.CustomEvent ?? CustomEvent;
    document.dispatchEvent(new Announcement(type, { detail: view }));
  };
  announce(INSPECT_VIEW_OPENED);
  let finished = false;
  return () => {
    if (finished) {
      return;
    }
    finished = true;
    announce(INSPECT_VIEW_CLOSED);
  };
}

/**
 * Calls `opened` when the first Inspect view opens and `closed` when the
 * last one has closed.
 */
export function watchInspectViews(
  target: Pick<Document, "addEventListener" | "removeEventListener">,
  listener: { opened(): void; closed(): void },
): Disposer {
  const views = new Set<unknown>();
  const onOpened = (event: Event) => {
    views.add((event as CustomEvent).detail);
    if (views.size === 1) {
      listener.opened();
    }
  };
  const onClosed = (event: Event) => {
    if (views.delete((event as CustomEvent).detail) && views.size === 0) {
      listener.closed();
    }
  };
  target.addEventListener(INSPECT_VIEW_OPENED, onOpened);
  target.addEventListener(INSPECT_VIEW_CLOSED, onClosed);
  return () => {
    target.removeEventListener(INSPECT_VIEW_OPENED, onOpened);
    target.removeEventListener(INSPECT_VIEW_CLOSED, onClosed);
  };
}
