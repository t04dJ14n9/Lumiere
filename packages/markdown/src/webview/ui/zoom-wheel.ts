/** How long after its last zoom wheel event the listener stays cancelable. */
const IDLE_MS = 250;

export type WheelZoom = (event: WheelEvent) => void;

/** What a wheel listener needs of the element it listens on. */
interface WheelRoot {
  addEventListener(
    type: "wheel",
    listener: (event: WheelEvent) => void,
    options: { passive: boolean; signal: AbortSignal },
  ): void;
}

/**
 * Ctrl or Cmd with the wheel, or a trackpad pinch (a wheel event with
 * `ctrlKey`), over a diagram or an image zooms it; a plain wheel scrolls the
 * note and is never touched.
 *
 * One listener serves every zoomable element under a root. It stays passive
 * (a cancelable wheel listener makes Chromium wait for the page before every
 * scroll tick, which the scroll quality check forbids) until a zoom gesture
 * begins, and is swapped for a cancelable one that stops the browser acting
 * on the gesture, until the gesture has paused. The first event of a gesture
 * is still heard by the passive listener: it zooms, but the browser may act
 * on it too, as the VS Code webview, which has no page zoom, does not.
 */
export class ZoomWheel {
  private readonly zooms = new WeakMap<Element, WheelZoom>();

  /** `zoom` handles the zoom gestures over `element`, until `signal` aborts. */
  register(element: Element, zoom: WheelZoom, signal: AbortSignal): void {
    this.zooms.set(element, zoom);
    signal.addEventListener("abort", () => this.zooms.delete(element), {
      once: true,
    });
  }

  /** Listen under `root`; returns how to stop. */
  listen(root: WheelRoot): () => void {
    let registration: AbortController | undefined;
    let canCancel = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const swap = (cancelable: boolean): void => {
      registration?.abort();
      registration = new AbortController();
      canCancel = cancelable;
      root.addEventListener("wheel", onWheel, {
        passive: !cancelable,
        signal: registration.signal,
      });
    };
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      const zoom = this.zoomAt(event.target);
      if (!zoom) {
        return;
      }
      if (canCancel) {
        event.preventDefault();
      }
      zoom(event);
      clearTimeout(timer);
      timer = setTimeout(() => swap(false), IDLE_MS);
      if (!canCancel) {
        swap(true);
      }
    };
    swap(false);
    return () => {
      clearTimeout(timer);
      registration?.abort();
    };
  }

  /** The zoom of the nearest zoomable element around `target`. */
  private zoomAt(target: EventTarget | null): WheelZoom | undefined {
    for (
      let node = target as Element | null;
      node && typeof node === "object";
      node = node.parentElement
    ) {
      const zoom = this.zooms.get(node);
      if (zoom) {
        return zoom;
      }
    }
    return undefined;
  }
}
