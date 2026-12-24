import { isMarkdownPath } from "../../shared/vault-path";
import type { LocalGraphOptions } from "./local-options";

export type LocalNodeKind = "note" | "attachment" | "tag" | "unresolved";

export interface LocalNode {
  id: string;
  kind: LocalNodeKind;
  /** A file's vault path, a tag with its `#`, or the name an unresolved link uses. */
  name: string;
  /** Hops from the focus. */
  hops: number;
}

export interface LocalEdge {
  source: string;
  target: string;
  count: number;
}

/** What the search reads, each call costing one note's own links, never the vault. */
export interface LinkLookup {
  /** Resolved links out of a note: target path → count (`resolvedLinks`). */
  outgoing(path: string): ReadonlyMap<string, number>;
  /** Notes linking to a file and how often (`backlinks`). */
  incoming(path: string): readonly { path: string; count: number }[];
  /** Links out of a note that name no file: name → count (`unresolvedLinks`). */
  unresolved(path: string): ReadonlyMap<string, number>;
  /** Whether a vault path is a note (`isNoteDot`; other files are attachments). */
  isNote(path: string): boolean;
  /** A note's tags, each with its `#`. */
  tags(path: string): readonly string[];
}

export interface Neighbourhood {
  nodes: LocalNode[];
  edges: LocalEdge[];
  /** The search reached more nodes than `limit` and stopped. */
  overflow: boolean;
}

type Traversal = Pick<
  LocalGraphOptions,
  | "depth"
  | "incoming"
  | "outgoing"
  | "neighbors"
  | "tags"
  | "attachments"
  | "existingOnly"
>;

/** A file that is a dot in its own right, not an attachment, as in Obsidian. */
export const isNoteDot = (path: string) =>
  isMarkdownPath(path) || /\.(?:canvas|base)$/iu.test(path);

// Tag and unresolved nodes are not vault paths. Paths are relative, so a
// leading slash never names a file.
export const tagNodeId = (tag: string) => `/tag/${tag}`;
const UNRESOLVED = "/unresolved/";
export const unresolvedNodeId = (name: string) => `${UNRESOLVED}${name}`;
/** The name a missing note's id carries; `undefined` for any other id. */
export const unresolvedName = (id: string) =>
  id.startsWith(UNRESOLVED) ? id.slice(UNRESOLVED.length) : undefined;

interface Walk {
  lookup: LinkLookup;
  options: Traversal;
  limit: number;
  nodes: Map<string, LocalNode>;
  edges: Map<string, LocalEdge>;
  next: string[];
  hops: number;
}

/**
 * Breadth-first from `focus`, `depth` hops. Each hop follows the enabled
 * directions from the nodes the last hop reached; the links it follows are
 * the edges drawn. With `neighbors` on, every link between nodes it reached
 * is drawn too. Only notes and attachments are searched from: tag and
 * unresolved nodes are where a search stops (README, limits).
 */
export function neighbourhood(
  focus: string,
  options: Traversal,
  lookup: LinkLookup,
  limit: number,
): Neighbourhood {
  const walk: Walk = {
    lookup,
    options,
    limit,
    nodes: new Map(),
    edges: new Map(),
    next: [],
    hops: 0,
  };
  visit(walk, focus, lookup.isNote(focus) ? "note" : "attachment", focus);
  let frontier = walk.next;
  for (let hop = 1; hop <= options.depth && frontier.length > 0; hop += 1) {
    walk.next = [];
    walk.hops = hop;
    for (const id of frontier) {
      expand(walk, id);
      if (walk.nodes.size > limit) {
        return { nodes: [], edges: [], overflow: true };
      }
    }
    frontier = walk.next;
  }
  if (options.neighbors) {
    linkReached(walk);
  }
  return {
    nodes: [...walk.nodes.values()],
    edges: [...walk.edges.values()],
    overflow: false,
  };
}

function expand(walk: Walk, id: string): void {
  const { lookup, options } = walk;
  if (options.outgoing) {
    for (const link of linksOut(walk, id)) {
      visit(walk, link.target, link.kind, link.name);
      addEdge(walk, id, link.target, link.count);
    }
  }
  if (options.incoming) {
    for (const source of lookup.incoming(id)) {
      const kind = lookup.isNote(source.path) ? "note" : "attachment";
      if (kind === "note" || options.attachments) {
        visit(walk, source.path, kind, source.path);
        addEdge(walk, source.path, id, source.count);
      }
    }
  }
}

/** A node's links that the filters let the search follow. */
function linksOut(
  walk: Walk,
  id: string,
): { target: string; kind: LocalNodeKind; name: string; count: number }[] {
  const { lookup, options } = walk;
  if (!lookup.isNote(id)) {
    return [];
  }
  const links: ReturnType<typeof linksOut> = [];
  for (const [path, count] of lookup.outgoing(id)) {
    const kind = lookup.isNote(path) ? "note" : "attachment";
    if (path !== id && (kind === "note" || options.attachments)) {
      links.push({ target: path, kind, name: path, count });
    }
  }
  if (!options.existingOnly) {
    for (const [name, count] of lookup.unresolved(id)) {
      links.push({
        target: unresolvedNodeId(name),
        kind: "unresolved",
        name,
        count,
      });
    }
  }
  if (options.tags) {
    for (const tag of lookup.tags(id)) {
      links.push({ target: tagNodeId(tag), kind: "tag", name: tag, count: 1 });
    }
  }
  return links;
}

function visit(
  walk: Walk,
  id: string,
  kind: LocalNodeKind,
  name: string,
): void {
  if (walk.nodes.has(id)) {
    return;
  }
  walk.nodes.set(id, { id, kind, name, hops: walk.hops });
  if (kind === "note" || kind === "attachment") {
    walk.next.push(id);
  }
}

function addEdge(
  walk: Walk,
  source: string,
  target: string,
  count: number,
): void {
  walk.edges.set(`${source}\0${target}`, { source, target, count });
}

/** Neighbor links: every link among the nodes reached, whichever way it was found. */
function linkReached(walk: Walk): void {
  for (const node of [...walk.nodes.values()]) {
    for (const link of linksOut(walk, node.id)) {
      if (walk.nodes.has(link.target)) {
        addEdge(walk, node.id, link.target, link.count);
      }
    }
  }
}
