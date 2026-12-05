import type { Endpoint } from "../../shared/rpc/endpoint";
import type { InspectLayout } from "../inspectLayout/api";

/** The graph panel's one Inspect view, as the window's layout record sees it. */
export interface GraphInspect {
  /**
   * The panel's page is ready: its panel takes the window's room, once. The
   * page is measured over `endpoint`. A page that is ready again (its panel
   * was hidden and shown) is the same view.
   */
  begin(endpoint: Endpoint): void;
  /** The panel was disposed: the view is over. */
  end(): void;
}

export function createGraphInspect(layout: InspectLayout): GraphInspect {
  let finish: (() => void) | undefined;
  return {
    begin(endpoint) {
      finish ??= layout.open(layout.meterOver(endpoint));
    },
    end() {
      finish?.();
      finish = undefined;
    },
  };
}
