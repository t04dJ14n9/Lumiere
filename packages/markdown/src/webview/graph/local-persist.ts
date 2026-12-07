import { DEFAULT_DEPTH } from "../../plugins/graph/depth";
import {
  defaultLocalOptions,
  readLocalOptions,
} from "../../plugins/graph/local-options";
import type { LocalGraphOptions } from "../../plugins/graph/local-options";
import type { GraphCamera } from "./canvas";

/** What the Local graph pane keeps between pages: its Filters and camera, never positions. */
export interface PersistedLocalGraph {
  /** Unset until the pane has had options: the host then picks the defaults. */
  options?: LocalGraphOptions;
  filtersOpen: boolean;
  camera?: GraphCamera;
}

export function readLocalState(value: unknown): PersistedLocalGraph {
  if (typeof value !== "object" || value === null) {
    return { filtersOpen: false };
  }
  const record = value as Record<string, unknown>;
  const camera = cameraOf(record.camera);
  return {
    ...(record.options === undefined
      ? {}
      : {
          options: readLocalOptions(
            record.options,
            defaultLocalOptions(DEFAULT_DEPTH),
          ),
        }),
    filtersOpen: record.filtersOpen === true,
    ...(camera ? { camera } : {}),
  };
}

function cameraOf(value: unknown): GraphCamera | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const { x, y, ratio, angle } = value as Record<string, unknown>;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof ratio !== "number" ||
    typeof angle !== "number"
  ) {
    return undefined;
  }
  return { x, y, ratio, angle };
}
