import type { Infer } from "@workshop/core";
import { t } from "@workshop/l10n";
import { isMarkdownPath, nameOf, stemOf } from "../../shared/vault-path";
import type { VaultIndex } from "../vault/api";
import {
  HARD_MAX_PAYLOAD_BYTES,
  LOCAL_MAX_EDGES,
  LOCAL_MAX_NODES,
} from "./admission";
import type { localProtocol } from "./local-protocol";
import type { LocalGraphOptions } from "./local-options";
import { isNoteDot, neighbourhood } from "./neighbourhood";
import type { LinkLookup, LocalEdge, LocalNode } from "./neighbourhood";
import { isInNoteLink, noteLinks } from "./project";

export type LocalSnapshot = Infer<
  (typeof localProtocol.notifications)["snapshot"]
>;
type DrawnNode = LocalSnapshot["nodes"][number];

/** Obsidian's colours by role: the active note stands out, tags and attachments have their own. */
const COLORS: Record<LocalNode["kind"] | "focus", string> = {
  focus: "#a882ff",
  note: "#8a8a8a",
  attachment: "#d4b13f",
  tag: "#5fa05f",
  // The page draws a missing note in the theme's faint colour.
  unresolved: "",
};

const MAX_ID = 1100;

export interface LocalRequest {
  index: Pick<
    VaultIndex,
    "resolvedLinks" | "unresolvedLinks" | "backlinks" | "metadata" | "file"
  >;
  scopeId: string;
  focusPath: string;
  options: LocalGraphOptions;
  completeness: LocalSnapshot["completeness"];
  maxNodes: number;
  maxEdges: number;
}

/** A pane with nothing to draw, saying why. */
export function emptyLocalSnapshot(reason: string): LocalSnapshot {
  return {
    scopeId: "",
    generation: 0,
    completeness: "ready",
    reason,
    nodes: [],
    edges: [],
  };
}

/** The focus's neighbourhood as the pane draws it. `generation` is left at 0 for the caller. */
export function localSnapshot(request: LocalRequest): LocalSnapshot {
  const { options } = request;
  if (request.focusPath.length > MAX_ID) {
    return {
      ...emptyLocalSnapshot(t("This note's path is too long to draw.")),
      scopeId: request.scopeId.slice(0, 2048),
    };
  }
  const maxNodes = Math.min(request.maxNodes, LOCAL_MAX_NODES);
  const maxEdges = Math.min(request.maxEdges, LOCAL_MAX_EDGES);
  const found = neighbourhood(
    request.focusPath,
    options,
    lookupOf(request.index, request.focusPath),
    maxNodes,
  );
  const base = {
    scopeId: request.scopeId.slice(0, 2048),
    generation: 0,
    focusId: request.focusPath,
    completeness: request.completeness,
  };
  if (found.overflow) {
    return refused(
      base,
      t(
        "This local graph reaches more than {0} dots. Lower the depth.",
        maxNodes,
      ),
    );
  }
  const kept = filtered(request.focusPath, found.nodes, found.edges, options);
  if (kept.edges.length > maxEdges) {
    return refused(
      base,
      t("This local graph has more than {0} links. Lower the depth.", maxEdges),
    );
  }
  return {
    ...base,
    nodes: kept.nodes.flatMap((node) =>
      drawnNode(node, request.focusPath, request.index),
    ),
    edges: kept.edges.flatMap(drawnEdge),
  };
}

/** Whether a snapshot, generation aside, would show what `other` shows; also its size. */
export function signatureOf(snapshot: LocalSnapshot): string {
  return JSON.stringify({ ...snapshot, generation: 0 });
}

/** A snapshot over the payload cap is sent as a refusal instead. */
export function withinPayload(
  snapshot: LocalSnapshot,
  signature: string,
): LocalSnapshot {
  if (new TextEncoder().encode(signature).length <= HARD_MAX_PAYLOAD_BYTES) {
    return snapshot;
  }
  return {
    ...snapshot,
    nodes: [],
    edges: [],
    reason: t("This graph is too large to draw. Lower the depth."),
  };
}

function refused(
  base: Omit<LocalSnapshot, "nodes" | "edges">,
  reason: string,
): LocalSnapshot {
  return { ...base, reason, nodes: [], edges: [] };
}

/** Links to and from excluded files are not followed; the focus always is. */
function lookupOf(index: LocalRequest["index"], focus: string): LinkLookup {
  const isShown = (path: string) =>
    path === focus || !index.file(path)?.excluded;
  return {
    outgoing: (path) =>
      new Map([...index.resolvedLinks(path)].filter(([to]) => isShown(to))),
    incoming: (path) =>
      index.backlinks(path).filter((source) => isShown(source.path)),
    unresolved: (path) => index.unresolvedLinks(path),
    isNote: isNoteDot,
    tags: (path) => [
      ...new Set(index.metadata(path)?.tags.map(({ tag }) => `#${tag}`) ?? []),
    ],
  };
}

/** Search keeps the focus and what it finds; Orphans off drops nodes left with no link. */
function filtered(
  focus: string,
  nodes: readonly LocalNode[],
  edges: readonly LocalEdge[],
  options: LocalGraphOptions,
): { nodes: LocalNode[]; edges: LocalEdge[] } {
  const query = options.search.trim().toLowerCase();
  let kept = query ? searched(focus, nodes, edges, query) : [...nodes];
  let ids = new Set(kept.map((node) => node.id));
  let links = edges.filter(
    (edge) => ids.has(edge.source) && ids.has(edge.target),
  );
  if (!options.orphans) {
    const linked = new Set(links.flatMap((edge) => [edge.source, edge.target]));
    kept = kept.filter((node) => node.id === focus || linked.has(node.id));
    ids = new Set(kept.map((node) => node.id));
    links = links.filter(
      (edge) => ids.has(edge.source) && ids.has(edge.target),
    );
  }
  return { nodes: kept, edges: links };
}

/** As in the vault graph, a missing note is not searched: it stays while a note found links it. */
function searched(
  focus: string,
  nodes: readonly LocalNode[],
  edges: readonly LocalEdge[],
  query: string,
): LocalNode[] {
  const found = new Set(
    nodes
      .filter(
        (node) =>
          node.id === focus ||
          (node.kind !== "unresolved" &&
            (titleOf(node).toLowerCase().includes(query) ||
              node.name.toLowerCase().includes(query))),
      )
      .map((node) => node.id),
  );
  const linked = new Set(
    edges.filter((edge) => found.has(edge.source)).map((edge) => edge.target),
  );
  return nodes.filter(
    (node) =>
      found.has(node.id) || (node.kind === "unresolved" && linked.has(node.id)),
  );
}

function titleOf(node: LocalNode): string {
  if (node.kind === "note" && isMarkdownPath(node.name)) {
    return stemOf(node.name);
  }
  if (node.kind === "tag") {
    return node.name;
  }
  return nameOf(node.name) || node.name;
}

function drawnNode(
  node: LocalNode,
  focus: string,
  index: LocalRequest["index"],
): DrawnNode[] {
  if (node.id.length > MAX_ID) {
    return [];
  }
  const isFocus = node.id === focus;
  return [
    {
      id: node.id,
      title: titleOf(node).slice(0, 500),
      kind: node.kind,
      color: isFocus ? COLORS.focus : COLORS[node.kind],
      focus: isFocus,
      indexing:
        node.kind === "note" &&
        isMarkdownPath(node.id) &&
        !index.metadata(node.id),
      ...(node.kind === "note" && linksItself(index, node.id)
        ? { selfLinked: true }
        : {}),
    },
  ];
}

function linksItself(index: LocalRequest["index"], path: string): boolean {
  const metadata = index.metadata(path);
  return (
    index.resolvedLinks(path).has(path) ||
    (metadata !== undefined && noteLinks(metadata).some(isInNoteLink))
  );
}

function drawnEdge(edge: LocalEdge): LocalSnapshot["edges"] {
  if (edge.source.length > MAX_ID || edge.target.length > MAX_ID) {
    return [];
  }
  return [
    {
      id: `${edge.source}->${edge.target}`,
      source: edge.source,
      target: edge.target,
      count: edge.count,
    },
  ];
}
