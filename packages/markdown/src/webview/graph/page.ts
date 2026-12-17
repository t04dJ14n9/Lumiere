import { Endpoint } from "../../shared/rpc/endpoint";
import { webviewTransport } from "../transport";

/** What `acquireVsCodeApi` returns in a graph page. */
export interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

/** The page's end of the graph RPC, one session per page load. */
export function pageEndpoint(vscode: VsCodeApi): Endpoint {
  return new Endpoint(
    webviewTransport(vscode),
    {
      after(ms, callback) {
        const timer = setTimeout(callback, ms);
        return () => clearTimeout(timer);
      },
    },
    undefined,
    { session: crypto.getRandomValues(new Uint32Array(4)).join("-") },
  );
}

/** The header above the drawing and the drawing's own host element. */
export function graphLayout(app: HTMLElement): {
  bar: HTMLElement;
  canvasHost: HTMLElement;
} {
  const bar = document.createElement("header");
  const canvasHost = document.createElement("div");
  canvasHost.id = "graph-canvas";
  app.append(bar, canvasHost);
  return { bar, canvasHost };
}

export function report(error: unknown): void {
  console.error(error);
}
