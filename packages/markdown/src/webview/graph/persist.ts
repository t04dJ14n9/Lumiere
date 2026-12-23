import { HARD_MAX_NODES } from "../../plugins/graph/admission";
import { clampDepth, DEFAULT_DEPTH } from "../../plugins/graph/depth";

export interface GraphViewState {
  mode: "global" | "local";
  depth: number;
  colorBy: "type" | "folder" | "tag";
  filters: {
    types: string[];
    tags: string[];
    folders: string[];
    text: string;
    showOrphans: boolean;
  };
}

export interface PersistedGraph extends GraphViewState {
  saved: boolean;
  camera?: { x: number; y: number; ratio: number; angle: number };
  positions: Record<string, { x: number; y: number }>;
}

export function defaultView(): GraphViewState {
  return {
    mode: "global",
    depth: DEFAULT_DEPTH,
    colorBy: "type",
    filters: {
      types: [],
      tags: [],
      folders: [],
      text: "",
      showOrphans: true,
    },
  };
}

/**
 * Merge a drawing's positions into all those laid out so far: a drawing holds
 * only the notes its filters left, and the others must come back where they
 * were. The page cannot tell a hidden note from a deleted one, so the ones
 * drawn longest ago go once there are too many.
 */
export function rememberPositions(
  laidOut: Map<string, { x: number; y: number }>,
  drawn: ReadonlyMap<string, { x: number; y: number }>,
): void {
  for (const [id, point] of drawn) {
    laidOut.delete(id);
    laidOut.set(id, point);
  }
  for (const id of laidOut.keys()) {
    if (laidOut.size <= 2 * HARD_MAX_NODES) {
      break;
    }
    laidOut.delete(id);
  }
}

/** Restore a previous panel. Anything unexpected falls back to a fresh view. */
export function readPersisted(value: unknown): PersistedGraph {
  const view = defaultView();
  if (!isRecord(value)) {
    return { ...view, saved: false, positions: {} };
  }
  const camera = cameraOf(value.camera);
  return {
    mode: value.mode === "local" ? "local" : "global",
    depth: clampDepth(value.depth),
    colorBy: colorOf(value.colorBy),
    filters: filtersOf(value.filters),
    saved: true,
    positions: positionsOf(value.positions),
    ...(camera ? { camera } : {}),
  };
}

function filtersOf(value: unknown): GraphViewState["filters"] {
  const filters = defaultView().filters;
  if (!isRecord(value)) {
    return filters;
  }
  return {
    types: strings(value.types),
    tags: strings(value.tags),
    folders: strings(value.folders),
    text: typeof value.text === "string" ? value.text.slice(0, 200) : "",
    // A panel saved with the old `orphans` ("only orphans") gets the default.
    showOrphans: value.showOrphans !== false,
  };
}

function cameraOf(value: unknown): PersistedGraph["camera"] | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const x = value.x;
  const y = value.y;
  const ratio = value.ratio;
  const angle = value.angle;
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

function positionsOf(value: unknown): PersistedGraph["positions"] {
  if (!isRecord(value)) {
    return {};
  }
  const positions: PersistedGraph["positions"] = {};
  for (const [id, point] of Object.entries(value)) {
    if (
      !isRecord(point) ||
      typeof point.x !== "number" ||
      typeof point.y !== "number"
    ) {
      continue;
    }
    positions[id] = { x: point.x, y: point.y };
  }
  return positions;
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === "string")
    .slice(0, 50);
}

function colorOf(value: unknown): GraphViewState["colorBy"] {
  if (value === "folder" || value === "tag") {
    return value;
  }
  return "type";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
