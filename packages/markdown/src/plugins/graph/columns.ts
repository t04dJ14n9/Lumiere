/**
 * A drawing as the vault graph sends it: columns, with each line naming its
 * ends by their place. At 10,000 dots an object per dot and per line costs
 * several times the bytes and the validation.
 */
import { isMarkdownPath, nameOf, stemOf } from "../../shared/vault-path";
import { unresolvedName } from "./neighbourhood";

export interface DrawingNode {
  id: string;
  title: string;
  /** Empty for a missing note. */
  color: string;
  /** Its metadata is not parsed yet. */
  indexing: boolean;
  /** It links itself, which counts to its size. */
  selfLinked?: boolean;
  /** The note a local graph is drawn around. */
  focus?: boolean;
  /** A link target with no file. */
  missing?: boolean;
}

export interface DrawingEdge {
  source: string;
  target: string;
  count: number;
}

export interface Columns {
  nodes: {
    /** Notes by vault path, missing notes by `/unresolved/<name>`. */
    ids: string[];
    /** By place in `ids`; empty for a missing note. */
    colors: string[];
    /** Places of the notes whose metadata is not parsed yet. */
    indexing: number[];
    /** Places of the notes that link themselves. */
    selfLinked: number[];
    /** Place of the note a local drawing is centred on. */
    focus?: number;
  };
  /** Source place, target place and number of links, line after line. */
  edges: number[];
}

/** Columns for these dots. A line with an end that is not among them is left out. */
export function packDrawing(
  nodes: readonly {
    id: string;
    color: string;
    indexing: boolean;
    selfLinked?: boolean;
    focus?: boolean;
  }[],
  edges: readonly DrawingEdge[],
): Columns {
  const places = new Map(nodes.map((node, place) => [node.id, place]));
  const lines: number[] = [];
  for (const edge of edges) {
    const source = places.get(edge.source);
    const target = places.get(edge.target);
    if (source !== undefined && target !== undefined) {
      lines.push(source, target, edge.count);
    }
  }
  const focus = nodes.findIndex((node) => node.focus);
  return {
    nodes: {
      ids: nodes.map((node) => node.id),
      colors: nodes.map((node) => node.color),
      indexing: nodes.flatMap((node, place) => (node.indexing ? [place] : [])),
      selfLinked: nodes.flatMap((node, place) =>
        node.selfLinked ? [place] : [],
      ),
      ...(focus < 0 ? {} : { focus }),
    },
    edges: lines,
  };
}

/** The dots and lines again. A dot is labelled with its file's name, as in Obsidian. */
export function unpackDrawing({ nodes, edges }: Columns): {
  nodes: DrawingNode[];
  edges: DrawingEdge[];
} {
  const indexing = new Set(nodes.indexing);
  const selfLinked = new Set(nodes.selfLinked);
  const dots = nodes.ids.map((id, place): DrawingNode => {
    const color = nodes.colors[place] ?? "";
    return {
      id,
      title: titleOf(id),
      color,
      indexing: indexing.has(place),
      ...(selfLinked.has(place) ? { selfLinked: true } : {}),
      ...(place === nodes.focus ? { focus: true } : {}),
      ...(color ? {} : { missing: true }),
    };
  });
  const lines: DrawingEdge[] = [];
  for (let at = 0; at + 2 < edges.length; at += 3) {
    const source = nodes.ids[edges[at]!];
    const target = nodes.ids[edges[at + 1]!];
    if (source !== undefined && target !== undefined) {
      lines.push({ source, target, count: edges[at + 2]! });
    }
  }
  return { nodes: dots, edges: lines };
}

/** A missing note's last part; a file's name, a Markdown note's without extension. */
function titleOf(id: string): string {
  const missing = unresolvedName(id);
  if (missing !== undefined) {
    return nameOf(missing) || missing;
  }
  return isMarkdownPath(id) ? stemOf(id) : nameOf(id);
}
