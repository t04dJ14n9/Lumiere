import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";

/**
 * How long the webview waits for a part's closing to resize the view. A part
 * that was already closed changes nothing, and no resize ever comes.
 */
export const RESIZE_WAIT_MS = 200;

/**
 * How long the host gives the webview to answer a question. A webview that
 * does not answer in this time cannot be measured: the layout falls back to
 * opening what it closed.
 */
export const ANSWER_TIMEOUT_MS = 1500;

const size = Schema.object({
  width: Schema.number().min(0).max(100_000),
  height: Schema.number().min(0).max(100_000),
});

/**
 * The note's webview and the window-level host half. The webview tells the
 * host when its first Inspect view opens and its last one closes; the host
 * asks how big the webview is. The notifications carry nothing: the host
 * knows the panel from the channel it came on, and the webview cannot name a
 * part or a command.
 */
export const protocol = defineProtocol("inspectLayout", {
  requests: {
    /** The webview's `innerWidth` and `innerHeight` now. */
    size: { params: Schema.object({}), result: size },
    /**
     * The size once it differs from `from`: at once if it already does, else
     * after the next `resize`, else the same size after `waitMs`.
     */
    change: {
      params: Schema.object({
        from: size,
        waitMs: Schema.number().min(0).max(1000),
      }),
      result: size,
    },
  },
  notifications: {
    opened: Schema.object({}),
    closed: Schema.object({}),
  },
});
