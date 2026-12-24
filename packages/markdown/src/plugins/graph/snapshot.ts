import type { Infer } from "@workshop/core";
import { HARD_MAX_PAYLOAD_BYTES } from "./admission";
import { packDrawing } from "./columns";
import { DEFAULT_DEPTH } from "./depth";
import { graphFacets } from "./facets";
import { filterGraph } from "./filters";
import type { GraphFilters } from "./filters";
import type { protocol } from "./protocol";
import { noteGraphSteps, noteNodes } from "./project";
import type { LinkSyntax } from "../../shared/vault-path";
import type { GraphNote, NoteGraph, ResolvedTarget } from "./project";
import type { GraphScope } from "./scope";
import { runSteps } from "./steps";
import { drawGraph } from "./view";
import type { DrawnNode } from "./view";
import { t } from "@workshop/l10n";

export type GraphSnapshot = Infer<(typeof protocol.notifications)["snapshot"]>;

export interface SnapshotRequest {
  scope: GraphScope;
  notes: readonly GraphNote[];
  resolve(
    linktext: string,
    sourcePath: string,
    syntax: LinkSyntax,
  ): ResolvedTarget;
  completeness: GraphSnapshot["completeness"];
  generation: number;
  mode: "global" | "local";
  depth: number;
  colorBy: "type" | "folder" | "tag";
  filters: GraphFilters;
  focusPath?: string;
  maxNodes: number;
  maxEdges: number;
}

/** A panel with nothing to draw. The generation still moves so a stale graph clears. */
export function emptySnapshot(
  generation: number,
  hasVaults: boolean,
): GraphSnapshot {
  return {
    scopeId: "",
    generation,
    completeness: "ready",
    scopeName: "",
    scopePath: "",
    mode: "global",
    depth: DEFAULT_DEPTH,
    colorBy: "type",
    focusExcluded: false,
    reason: hasVaults
      ? t("Choose a vault to graph")
      : t("No vault folder is open. Open a folder to draw its notes."),
    ...packDrawing([], []),
    legend: [],
    facets: { types: [], tags: [], folders: [] },
  };
}

/**
 * Resolving links is most of the cost of a large vault, and a global graph
 * refused for its note count shows none: it is projected without them. A
 * local graph and hiding orphans need the links to know which notes count.
 */
function* projectGraph(request: SnapshotRequest): Generator<void, NoteGraph> {
  if (request.mode === "global" && request.filters.showOrphans) {
    const unlinked = { nodes: noteNodes(request.notes), edges: [] };
    const shown = filterGraph(unlinked, request.filters);
    if (shown.nodes.length > request.maxNodes) {
      return unlinked;
    }
  }
  return yield* noteGraphSteps({
    notes: request.notes,
    resolve: request.resolve,
  });
}

/** Project the vault, draw the requested view, and refuse an oversized payload. */
export function presentSnapshot(request: SnapshotRequest): GraphSnapshot {
  return runSteps(snapshotSteps(request));
}

/** `presentSnapshot` with a chance to take other events while links are resolved. */
export function* snapshotSteps(
  request: SnapshotRequest,
): Generator<void, GraphSnapshot> {
  const graph = yield* projectGraph(request);
  yield;
  return yield* drawnSnapshot(graph, request);
}

function* drawnSnapshot(
  graph: NoteGraph,
  request: SnapshotRequest,
): Generator<void, GraphSnapshot> {
  const focusId =
    request.focusPath && request.focusPath.length <= 1024
      ? request.focusPath
      : undefined;
  const drawn = drawGraph(graph, {
    mode: request.mode,
    depth: request.depth,
    colorBy: request.colorBy,
    filters: request.filters,
    ...(focusId ? { focusId } : {}),
    maxNodes: request.maxNodes,
    maxEdges: request.maxEdges,
  });
  yield;
  const snapshot: GraphSnapshot = {
    scopeId: clip(request.scope.id, 2048),
    generation: request.generation,
    completeness: request.completeness,
    scopeName: clip(request.scope.name, 500),
    scopePath: clip(request.scope.vaultRoot, 1024),
    mode: request.mode,
    depth: request.depth,
    colorBy: request.colorBy,
    focusExcluded: drawn.focusExcluded,
    ...(drawn.reason ? { reason: clip(drawn.reason, 500) } : {}),
    // A path the protocol cannot carry is left out, with its lines.
    ...packDrawing(drawn.nodes.filter(fits), drawn.edges),
    legend: drawn.legend.map((entry) => ({
      key: clip(entry.key, 200),
      color: entry.color,
      count: entry.count,
    })),
    facets: graphFacets(graph),
  };
  return guardPayload(snapshot);
}

function fits(node: DrawnNode): boolean {
  return node.id.length <= 1024;
}

function guardPayload(snapshot: GraphSnapshot): GraphSnapshot {
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  if (bytes <= HARD_MAX_PAYLOAD_BYTES) {
    return snapshot;
  }
  return {
    ...snapshot,
    ...packDrawing([], []),
    legend: [],
    reason: t("This graph is too large to draw. Narrow the filters."),
  };
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}
