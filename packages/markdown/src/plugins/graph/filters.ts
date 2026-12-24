import type { NoteEdge, NoteGraph, NoteNode } from "./project";

export interface GraphFilters {
  types: readonly string[];
  tags: readonly string[];
  folders: readonly string[];
  text: string;
  /** Obsidian's "Existing files only": on hides missing notes and their lines. */
  existingOnly: boolean;
  /** Obsidian's `showOrphans`: on by default; off hides notes with no links. */
  showOrphans: boolean;
}

export const emptyFilters = (): GraphFilters => ({
  types: [],
  tags: [],
  folders: [],
  text: "",
  existingOnly: false,
  showOrphans: true,
});

/**
 * The dots and lines the filters leave, as in Obsidian. A missing note has no
 * name to search and no type, tag or folder: it stays while a note that passes
 * links to it. Orphans off then drops the dots with no line in what is left.
 */
export function filterGraph(
  graph: NoteGraph,
  filters: GraphFilters,
): NoteGraph {
  const shown = passing(graph, filters);
  let edges = graph.edges.filter(
    (edge) => shown.has(edge.source) && shown.has(edge.target),
  );
  let nodes = graph.nodes.filter((node) => shown.has(node.id));
  if (!filters.showOrphans) {
    const linked = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
    nodes = nodes.filter((node) => linked.has(node.id));
    edges = edges.filter(
      (edge) => linked.has(edge.source) && linked.has(edge.target),
    );
  }
  return { nodes, edges };
}

function passing(graph: NoteGraph, filters: GraphFilters): Set<string> {
  const ids = new Set<string>();
  const missing = new Set<string>();
  for (const node of graph.nodes) {
    if (node.missing) {
      missing.add(node.id);
    } else if (matches(node, filters)) {
      ids.add(node.id);
    }
  }
  if (!filters.existingOnly) {
    for (const edge of graph.edges) {
      if (ids.has(edge.source) && missing.has(edge.target)) {
        ids.add(edge.target);
      }
    }
  }
  return ids;
}

/**
 * Undirected neighbourhood of `focusId` on an already filtered graph.
 * An excluded focus is not replaced with another node.
 */
export function localGraph(
  graph: NoteGraph,
  focusId: string | undefined,
  depth: number,
): { graph: NoteGraph; focusExcluded: boolean } {
  if (!focusId || !graph.nodes.some((node) => node.id === focusId)) {
    return { graph: { nodes: [], edges: [] }, focusExcluded: true };
  }
  const adjacency = undirected(graph.edges);
  // As in the Local Graph pane, a missing note is where the search stops.
  const missing = new Set(
    graph.nodes.filter((node) => node.missing).map((node) => node.id),
  );
  const keep = new Set<string>([focusId]);
  let frontier = [focusId];
  for (let hop = 0; hop < depth; hop += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbour of missing.has(id)
        ? []
        : (adjacency.get(id) ?? [])) {
        if (!keep.has(neighbour)) {
          keep.add(neighbour);
          next.push(neighbour);
        }
      }
    }
    frontier = next;
  }
  return {
    graph: {
      nodes: graph.nodes.filter((node) => keep.has(node.id)),
      edges: graph.edges.filter(
        (edge) => keep.has(edge.source) && keep.has(edge.target),
      ),
    },
    focusExcluded: false,
  };
}

function matches(node: NoteNode, filters: GraphFilters): boolean {
  if (!facet(filters.types, node.type ? [node.type] : [])) {
    return false;
  }
  if (!facet(filters.tags, node.tags)) {
    return false;
  }
  if (!folderFacet(node.folder, filters.folders)) {
    return false;
  }
  return textMatches(node, filters.text);
}

function facet(wanted: readonly string[], have: readonly string[]): boolean {
  if (wanted.length === 0) {
    return true;
  }
  const owned = new Set(have);
  return wanted.some((item) => owned.has(item));
}

function folderFacet(folder: string, prefixes: readonly string[]): boolean {
  if (prefixes.length === 0) {
    return true;
  }
  return prefixes.some((prefix) => folderMatches(folder, prefix));
}

export function folderMatches(folder: string, prefix: string): boolean {
  const normalized = prefix.replace(/^\/+|\/+$/g, "");
  if (!normalized) {
    return false;
  }
  return folder === normalized || folder.startsWith(`${normalized}/`);
}

function textMatches(node: NoteNode, text: string): boolean {
  const query = text.trim().toLowerCase();
  if (!query) {
    return true;
  }
  const haystack = [
    node.title,
    node.alternativeTitle ?? "",
    node.path,
    node.description ?? "",
  ]
    .join("\n")
    .toLowerCase();
  return haystack.includes(query);
}

function undirected(edges: readonly NoteEdge[]): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    const next = adjacency.get(from) ?? new Set<string>();
    next.add(to);
    adjacency.set(from, next);
  };
  for (const edge of edges) {
    add(edge.source, edge.target);
    add(edge.target, edge.source);
  }
  return adjacency;
}
