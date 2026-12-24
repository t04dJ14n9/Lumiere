import { admit } from "./admission";
import { clampDepth } from "./depth";
import { filterGraph, localGraph } from "./filters";
import type { GraphFilters } from "./filters";
import type { NoteGraph } from "./project";

const PALETTE = [
  "#4e79a7",
  "#f28e2b",
  "#e15759",
  "#76b7b2",
  "#59a14f",
  "#edc948",
  "#b07aa1",
  "#ff9da7",
  "#9c755f",
  "#bab0ac",
];

export interface GraphViewRequest {
  mode: "global" | "local";
  depth: number;
  colorBy: "type" | "folder" | "tag";
  filters: GraphFilters;
  focusId?: string;
  maxNodes: number;
  maxEdges: number;
}

export interface DrawnNode {
  id: string;
  title: string;
  /** Its metadata is not parsed yet. */
  indexing: boolean;
  selfLinked?: boolean;
  /** Empty for a missing note: the page draws it in the theme's faint colour. */
  color: string;
  colorKey: string;
  focus?: boolean;
  missing?: boolean;
}

export interface DrawnGraph {
  nodes: DrawnNode[];
  edges: NoteGraph["edges"];
  focusExcluded: boolean;
  /** Why a graph over the caps is not drawn. */
  reason?: string;
  legend: { key: string; color: string; count: number }[];
}

/** Filter, take the local neighbourhood, then refuse anything over the hard caps. */
export function drawGraph(
  graph: NoteGraph,
  request: GraphViewRequest,
): DrawnGraph {
  const filtered = filterGraph(graph, request.filters);
  const local =
    request.mode === "local"
      ? localGraph(filtered, request.focusId, clampDepth(request.depth))
      : { graph: filtered, focusExcluded: false };
  const admission = admit(local.graph.nodes, local.graph.edges, request);
  const drawn = admission.accepted
    ? colorNodes(local.graph, request.colorBy, localFocus(request))
    : [];
  return {
    nodes: drawn,
    edges: admission.accepted ? local.graph.edges : [],
    focusExcluded: local.focusExcluded,
    ...(admission.reason ? { reason: admission.reason } : {}),
    legend: legendOf(drawn),
  };
}

function localFocus(request: GraphViewRequest): string | undefined {
  return request.mode === "local" ? request.focusId : undefined;
}

function colorNodes(
  graph: NoteGraph,
  colorBy: GraphViewRequest["colorBy"],
  focusId: string | undefined,
): DrawnNode[] {
  return graph.nodes.map((node) => {
    const colorKey = node.missing ? "" : keyFor(node, colorBy);
    return {
      id: node.id,
      title: node.title,
      indexing: node.indexing,
      ...(node.selfLinked ? { selfLinked: true } : {}),
      color: node.missing ? "" : colorFor(colorKey),
      colorKey,
      ...(node.missing ? { missing: true } : {}),
      ...(node.id === focusId ? { focus: true } : {}),
    };
  });
}

function keyFor(
  node: NoteGraph["nodes"][number],
  colorBy: GraphViewRequest["colorBy"],
): string {
  if (colorBy === "folder") {
    return node.folder || "(root)";
  }
  if (colorBy === "tag") {
    return node.tags[0] || "(none)";
  }
  return node.type || "(none)";
}

function legendOf(nodes: readonly DrawnNode[]): DrawnGraph["legend"] {
  const counts = new Map<string, { color: string; count: number }>();
  for (const node of nodes.filter((drawn) => !drawn.missing)) {
    const current = counts.get(node.colorKey) ?? {
      color: node.color,
      count: 0,
    };
    current.count += 1;
    counts.set(node.colorKey, current);
  }
  return [...counts]
    .map(([key, value]) => ({ key, color: value.color, count: value.count }))
    .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
    .slice(0, 40);
}

function colorFor(key: string): string {
  let hash = 0;
  for (const char of key) {
    hash = Math.imul(hash, 31) + char.charCodeAt(0);
  }
  return PALETTE[Math.abs(hash) % PALETTE.length] ?? PALETTE[0]!;
}
