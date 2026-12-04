import { isUnzoomed, stepZoom, zoomByFactor } from "../../shared/zoom";
import type { ZoomStore } from "../../shared/zoom-store";
import { wheelZoomFactor } from "../../shared/wheel-zoom";
import { WheelZoomAnchor } from "./wheel-zoom-anchor";
import { invalidateWidgetHeight } from "./widget-measure";
import { zoomActionOf, type ZoomControls } from "./zoom-controls";

/** What a diagram or an image does to show a zoom. */
export interface ZoomSurface {
  /**
   * Draw the zoom; at 100 % there is nothing to draw, and nothing is touched.
   * `fromUser` is false while the note is being drawn and true for a change
   * the reader made: only the latter may read the layout.
   */
  apply(percent: number, fromUser: boolean): void;
  /** The zoom that fits the column (100 % when it already fits). */
  fit(): number;
  /** What grows with the zoom, and what scrolls it sideways when it is wide. */
  element: Element;
  scroller: Element;
}

export interface ZoomBinding {
  store: ZoomStore;
  /** What the zoom is kept under: the diagram's source or the image inclusion. */
  key: string;
  surface: ZoomSurface;
  controls: ZoomControls;
  /** Called when a zoom changes the layout, after the first drawing. */
  measure(): void;
  signal: AbortSignal;
}

/**
 * Keep one drawn diagram or image at its key's zoom: draw it now, redraw it
 * when the key's zoom changes (a twin of it, a new default), and zoom it
 * from its buttons. Returns what a wheel gesture over it does.
 *
 * Nothing is read from the layout and nothing written while the zoom is
 * 100 %, which is how nearly every render starts.
 */
export function bindZoom(binding: ZoomBinding): (event: WheelEvent) => void {
  const { store, key, surface, controls, signal } = binding;
  const first = store.zoomOf(key);
  if (!isUnzoomed(first)) {
    surface.apply(first, false);
  }
  const stop = store.subscribe(key, (percent) => {
    surface.apply(percent, true);
    controls.show(percent);
    invalidateWidgetHeight(surface.element);
    binding.measure();
  });
  signal.addEventListener("abort", stop, { once: true });
  controls.element.addEventListener(
    "click",
    (event) => {
      const action = zoomActionOf(event);
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        zoomFrom(binding, action);
      }
    },
    { signal },
  );
  return wheelZoomGesture(binding);
}

function zoomFrom(
  { store, key, surface }: ZoomBinding,
  action: "out" | "reset" | "in" | "fit",
): void {
  const current = store.zoomOf(key);
  if (action === "reset") {
    store.reset(key);
  } else if (action === "fit") {
    store.set(key, surface.fit());
  } else {
    store.set(key, stepZoom(current, action === "in" ? 1 : -1));
  }
}

/** Zoom by the wheel's delta, keeping the point under the pointer in place. */
function wheelZoomGesture({ store, key, surface, signal }: ZoomBinding) {
  let anchor: WheelZoomAnchor | undefined;
  let lastZoom: number | undefined;
  let lastEvent = -Infinity;
  return (event: WheelEvent): void => {
    const current = store.zoomOf(key);
    const next = zoomByFactor(current, wheelZoomFactor(event));
    if (next === current || signal.aborted) {
      return;
    }
    if (!anchor || lastZoom !== current || event.timeStamp - lastEvent >= 250) {
      anchor = new WheelZoomAnchor(surface);
    }
    lastEvent = event.timeStamp;
    lastZoom = next;
    const settle = anchor.beforeZoom(
      { x: event.clientX, y: event.clientY },
      next / current,
      () => !signal.aborted && store.zoomOf(key) === next,
    );
    store.set(key, next);
    settle();
  };
}
