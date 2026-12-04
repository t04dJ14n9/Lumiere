import type { Cancellation } from "../../shared/rpc/lifecycle";

const INSPECTOR_EVENT = "lumiere-inspector";

/** An inspector opened or closed: the layout follows. */
export function announceInspector(
  doc: Document | undefined,
  isOpen: boolean,
): void {
  // Unit tests drive the inspectors with a partial DOM.
  if (typeof CustomEvent !== "function") {
    return;
  }
  doc?.dispatchEvent?.(new CustomEvent(INSPECTOR_EVENT, { detail: isOpen }));
}

/** Follow `announceInspector` in `doc`; returns the disposer. */
export function watchInspectors(
  doc: Document,
  changed: (open: boolean) => void,
): () => void {
  let open = false;
  const listener = (event: Event) => {
    open = (event as CustomEvent<unknown>).detail === true;
    changed(open);
  };
  doc.addEventListener(INSPECTOR_EVENT, listener);
  return () => {
    doc.removeEventListener(INSPECTOR_EVENT, listener);
    if (open) {
      changed(false);
    }
  };
}

/** Allow a paint after the host command before sampling. A hidden tab need never paint. */
export function paintedViewport(
  win: Window,
  token: Cancellation,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    let frame = win.requestAnimationFrame(() => {
      frame = win.requestAnimationFrame(() => {
        void stop();
        resolve({ width: win.innerWidth, height: win.innerHeight });
      });
    });
    const stop = token.onCancel(() => {
      win.cancelAnimationFrame(frame);
      reject(new Error("Inspector viewport measurement cancelled"));
    });
  });
}
