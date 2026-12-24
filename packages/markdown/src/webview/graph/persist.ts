import { HARD_MAX_NODES } from "../../plugins/graph/admission";
import { unresolvedName } from "../../plugins/graph/neighbourhood";
import { isMarkdownPath, nameOf, stemOf } from "../../shared/vault-path";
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
    existingOnly: boolean;
    showOrphans: boolean;
  };
}

export interface PersistedGraph extends GraphViewState {
  saved: boolean;
  /** False while a layout run had not finished: a restored page runs it again. */
  settled: boolean;
  /** The number of the last rename applied to `positions`. */
  renamedThrough: number;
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
      existingOnly: false,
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

/**
 * The pairs of `renamed` numbered after `applied`, where `through` numbers the
 * last pair. A pair applied again would move whatever took the old name since.
 */
export function newRenames(
  renamed: readonly string[],
  through: number,
  applied: number,
): string[] {
  return renamed.slice(Math.max(0, renamed.length - 2 * (through - applied)));
}

/**
 * Give a dot that changed its id the place it had: a renamed note (the
 * `renamed` pairs not yet applied, old then new), a note just made from its
 * missing dot, or a deleted note that is still linked. The place moves with
 * the dot, so none is left behind to be taken for a later one.
 */
export function carryPositions(
  laidOut: Map<string, { x: number; y: number }>,
  drawing: readonly { id: string; missing?: boolean }[],
  renamed: readonly string[],
): void {
  for (let at = 0; at + 1 < renamed.length; at += 2) {
    const [from, to] = [renamed[at]!, renamed[at + 1]!];
    const point = laidOut.get(from);
    if (point) {
      laidOut.set(to, point);
      laidOut.delete(from);
    }
  }
  const added = drawing.filter((node) => !laidOut.has(node.id));
  if (added.length === 0) {
    return;
  }
  const drawn = new Set(drawing.map((node) => node.id));
  const left = new Map(
    [...laidOut.keys()]
      .filter((id) => !drawn.has(id))
      .map((id) => [namedAs(id), id]),
  );
  for (const node of added) {
    // The other kind of the same name: a note's missing dot, or the reverse.
    const [kind, name] = namedAs(node.id).split(":", 2);
    const from = left.get(`${kind === "note" ? "missing" : "note"}:${name}`);
    const point = from === undefined ? undefined : laidOut.get(from);
    if (from !== undefined && point) {
      laidOut.set(node.id, point);
      laidOut.delete(from);
    }
  }
}

function namedAs(id: string): string {
  const missing = unresolvedName(id);
  if (missing !== undefined) {
    return `missing:${nameOf(missing)}`;
  }
  // Only a Markdown note's extension is left out of a link to it.
  return `note:${isMarkdownPath(id) ? stemOf(id) : nameOf(id)}`;
}

/** Restore a previous panel. Anything unexpected falls back to a fresh view. */
export function readPersisted(value: unknown): PersistedGraph {
  const view = defaultView();
  if (!isRecord(value)) {
    return {
      ...view,
      saved: false,
      settled: false,
      renamedThrough: 0,
      positions: {},
    };
  }
  const camera = cameraOf(value.camera);
  return {
    mode: value.mode === "local" ? "local" : "global",
    depth: clampDepth(value.depth),
    colorBy: colorOf(value.colorBy),
    filters: filtersOf(value.filters),
    saved: true,
    settled: value.settled !== false,
    renamedThrough:
      typeof value.renamedThrough === "number" ? value.renamedThrough : 0,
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
    existingOnly: value.existingOnly === true,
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
