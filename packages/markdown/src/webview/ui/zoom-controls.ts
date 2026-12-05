import { ZOOM_MAX, ZOOM_MIN, formatZoom } from "../../shared/zoom";
import { t } from "@workshop/l10n";

export type ZoomAction = "out" | "reset" | "in" | "fit";

/** The buttons that zoom a diagram or an image in the note. */
export interface ZoomControls {
  readonly element: HTMLElement;
  /** Show the zoom now in effect. */
  show(percent: number): void;
}

function zoomButton(
  doc: Document,
  action: ZoomAction,
  text: string,
): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.dataset.zoom = action;
  button.dataset.zoomLabel = text;
  return button;
}

/** Name a button for the eye (its tooltip) and for assistive technology. */
function name(button: HTMLElement, label: string): void {
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
}

/**
 * Zoom out, the current zoom (which resets it), zoom in, and Fit. They are
 * plain buttons, reached by Tab like the rest of a block's chrome, and drawn
 * at the zoom `percent`.
 */
export function createZoomControls(
  doc: Document,
  percent: number,
): ZoomControls {
  const group = doc.createElement("div");
  group.className = "mw-zoom";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", t("Zoom"));
  const out = zoomButton(doc, "out", "−");
  name(out, t("Zoom out"));
  const reset = zoomButton(doc, "reset", "");
  const zoomIn = zoomButton(doc, "in", "+");
  name(zoomIn, t("Zoom in"));
  const fit = zoomButton(doc, "fit", t("Fit"));
  name(fit, t("Fit to the note's width"));
  group.append(out, reset, zoomIn, fit);
  const show = (value: number): void => {
    reset.dataset.zoomLabel = formatZoom(value);
    name(reset, t("Reset zoom (now {0}%)", Math.round(value)));
    out.disabled = value <= ZOOM_MIN;
    zoomIn.disabled = value >= ZOOM_MAX;
  };
  show(percent);
  return { element: group, show };
}

/** Which button of the controls an event came from. */
export function zoomActionOf(event: Event): ZoomAction | undefined {
  const target = event.target;
  const button =
    target instanceof Element ? target.closest("button[data-zoom]") : null;
  const action = button?.getAttribute("data-zoom");
  return action === "out" ||
    action === "reset" ||
    action === "in" ||
    action === "fit"
    ? action
    : undefined;
}
