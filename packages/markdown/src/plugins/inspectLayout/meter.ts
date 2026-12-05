import type { Endpoint } from "../../shared/rpc/endpoint";
import type { ViewMeter } from "./api";
import { ANSWER_TIMEOUT_MS, RESIZE_WAIT_MS, protocol } from "./protocol";

/**
 * A view's webview, measured over its RPC endpoint. Any failure (no answer
 * in time, an endpoint already disposed, a webview that does not serve the
 * questions) is an unknown size, never an error.
 */
export function rpcMeter(
  endpoint: Endpoint,
  options: { timeoutMs?: number } = {},
): ViewMeter {
  const timeout = options.timeoutMs ?? ANSWER_TIMEOUT_MS;
  return {
    size: () =>
      endpoint.call(protocol, "size", {}, { timeout }).catch(() => undefined),
    change: (from) =>
      endpoint
        .call(
          protocol,
          "change",
          { from, waitMs: RESIZE_WAIT_MS },
          { timeout: timeout + RESIZE_WAIT_MS },
        )
        .catch(() => undefined),
  };
}
