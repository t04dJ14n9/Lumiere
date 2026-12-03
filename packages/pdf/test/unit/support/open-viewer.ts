import type { HostMessage } from "../../../src/shared/messages";
import { DEFAULT_VIEW_CHOICES } from "../../../src/shared/view-settings";
import type { ViewState } from "../../../src/shared/view-state";

/** What a viewer that has the PDF open reports: a view of its first page. */
const OPENED_VIEW: ViewState = {
  ...DEFAULT_VIEW_CHOICES,
  page: 1,
  readingPage: 1,
  pageCount: 1,
  zoomPercent: 100,
  zoom: 100,
  fit: null,
  tool: "text",
  top: 0,
  left: 0,
  canGoBack: false,
  canGoForward: false,
};

/** The patch a viewer that opened load `load` sends first. */
export function openedViewReport(load: number, version: number) {
  return {
    type: "patch",
    version,
    load,
    patch: { view: OPENED_VIEW },
  };
}

/**
 * Makes a fake webview behave as one whose viewer opens each PDF it is sent:
 * call the result with every message the host posts, and it answers each
 * `load` with the view report the real viewer sends once a page is laid out.
 * A viewer that cannot open the PDF (damaged, locked) never reports, so a
 * test of that leaves this out.
 */
export function viewerOpensEachLoad(
  deliver: (message: unknown) => unknown,
): (posted: HostMessage) => void {
  let version = 0;
  return (posted) => {
    if (posted.type !== "load") {
      return;
    }
    const { load } = posted;
    // After the host finished sending the load: it drops patches until then.
    queueMicrotask(() => {
      void deliver(openedViewReport(load, ++version));
    });
  };
}
