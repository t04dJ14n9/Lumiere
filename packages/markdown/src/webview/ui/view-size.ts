import type { Disposer } from "@workshop/core";
import type { Endpoint } from "../../shared/rpc/endpoint";
import { protocol } from "../../plugins/inspectLayout/protocol";

/** The part of `window` that says how big the page is. */
export type SizedWindow = Pick<
  Window,
  "innerWidth" | "innerHeight" | "addEventListener" | "removeEventListener"
>;

interface Size {
  width: number;
  height: number;
}

/**
 * Answers the host's questions about how big this page is, for an Inspect
 * view: VS Code closing a side bar or the panel resizes the page, and the
 * host reads from that whether the part was open. Used by the note and by
 * the graph's panel, which each serve it on their own endpoint.
 */
export function serveViewSize(rpc: Endpoint, win: SizedWindow): Disposer {
  const size = (): Size => ({
    width: win.innerWidth,
    height: win.innerHeight,
  });
  const stops = [
    rpc.handle(protocol, "size", () => size()),
    rpc.handle(protocol, "change", ({ from, waitMs }) =>
      sizeOtherThan(win, from, waitMs),
    ),
  ];
  return () => {
    for (const stop of stops) {
      void stop();
    }
  };
}

/**
 * The size once it differs from `from`: now if it does, after a `resize`
 * that brought it there, or the unchanged size when `waitMs` passes. A
 * `resize` that leaves the size alone does not end the wait.
 */
function sizeOtherThan(
  win: SizedWindow,
  from: Size,
  waitMs: number,
): Promise<Size> {
  const current = (): Size => ({
    width: win.innerWidth,
    height: win.innerHeight,
  });
  const differs = () =>
    win.innerWidth !== from.width || win.innerHeight !== from.height;
  if (differs()) {
    return Promise.resolve(current());
  }
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      win.removeEventListener("resize", onResize);
      resolve(current());
    };
    const onResize = () => {
      if (differs()) {
        finish();
      }
    };
    const timer = setTimeout(finish, waitMs);
    win.addEventListener("resize", onResize);
  });
}
