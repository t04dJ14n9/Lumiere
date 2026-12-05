import type { Endpoint } from "../../shared/rpc/endpoint";

/** How big a view's webview is, as the webview reports it (`innerWidth`, `innerHeight`). */
export interface ViewSize {
  readonly width: number;
  readonly height: number;
}

/**
 * How the host asks an Inspect view's webview about its size. A part of the
 * window closing shows up there: the view grows by the room the part had.
 * Both questions answer `undefined` when the webview cannot say: it never
 * answers, or it is gone.
 */
export interface ViewMeter {
  /** The size now. */
  size(): Promise<ViewSize | undefined>;
  /**
   * The size once it differs from `from`, which the webview knows after its
   * next `resize`, or after a short time limit when none comes (a part that
   * was already closed changes nothing).
   */
  change(from: ViewSize): Promise<ViewSize | undefined>;
}

/**
 * Inspect views take the window's room: while one is open, VS Code's side
 * bars and panel are closed, and the ones that were open come back when the
 * last view finishes.
 */
export interface InspectLayout {
  /**
   * An Inspect view opened. Returns what to call when it finishes, by any
   * route; calling it again does nothing.
   */
  open(meter: ViewMeter): () => void;
  /**
   * A meter for a webview reached over `endpoint`, which serves the
   * inspectLayout protocol's questions (`serveViewSize`). For a view that
   * has an endpoint of its own, as the graph's panel does.
   */
  meterOver(endpoint: Endpoint): ViewMeter;
}

declare module "@workshop/core" {
  interface Services {
    inspectLayout: InspectLayout;
  }
}
