import type { NoteMetadata } from "../../markdown/metadata";
import { linkpathOf, linkSyntax } from "../../markdown/metadata/linkpaths";
import { tagsPropertyKey } from "../../markdown/tags/grammar";
import {
  extensionOf,
  folderOf,
  isMarkdownPath,
  stemOf,
  type LinkSyntax,
} from "../../shared/vault-path";

export interface GraphNote {
  path: string;
  metadata?: NoteMetadata;
}

export interface ResolvedTarget {
  status: "file" | "missing";
  path?: string;
}

export interface NoteNode {
  id: string;
  path: string;
  /** The file's name without extension, as Obsidian labels a node. */
  title: string;
  /** The `title` property, which only the text filter reads. */
  alternativeTitle?: string;
  description?: string;
  type?: string;
  folder: string;
  tags: readonly string[];
  /** Its metadata is not parsed yet. */
  indexing: boolean;
  /** No link to or from another note. */
  orphan: boolean;
}

export interface NoteEdge {
  id: string;
  source: string;
  target: string;
  count: number;
}

export interface NoteGraph {
  nodes: NoteNode[];
  edges: NoteEdge[];
}

/** Note graph for one vault. Edges are directed and aggregated. */
export function buildNoteGraph(input: {
  notes: readonly GraphNote[];
  resolve(
    linktext: string,
    sourcePath: string,
    syntax: LinkSyntax,
  ): ResolvedTarget;
}): NoteGraph {
  const nodes = noteNodes(input.notes);
  const byPath = new Map(nodes.map((node) => [node.path, node]));
  const counts = new Map<string, number>();
  const neighbours = new Map<string, Set<string>>(
    nodes.map((node) => [node.id, new Set()]),
  );
  for (const note of input.notes) {
    const source = byPath.get(note.path);
    if (!source || !note.metadata) {
      continue;
    }
    for (const link of noteLinks(note.metadata)) {
      const target = linkedNote(input, source.path, link, byPath);
      if (target) {
        recordLink(source.id, target, counts, neighbours);
      }
    }
  }
  for (const node of nodes) {
    node.orphan = !neighbours.get(node.id)?.size;
  }
  return { nodes, edges: edgesFrom(counts) };
}

export function noteNodes(notes: readonly GraphNote[]): NoteNode[] {
  return notes
    .filter((note) => isMarkdownPath(note.path))
    .map((note) => {
      const frontmatter = note.metadata?.frontmatter;
      const description = frontmatterText(frontmatter, "description");
      const type = frontmatterText(frontmatter, "type");
      const alternativeTitle = frontmatterText(frontmatter, "title");
      return {
        id: note.path,
        path: note.path,
        title: stemOf(note.path),
        ...(alternativeTitle ? { alternativeTitle } : {}),
        ...(description ? { description } : {}),
        ...(type ? { type } : {}),
        folder: folderOf(note.path),
        tags: frontmatterTags(frontmatter),
        indexing: note.metadata === undefined,
        orphan: true,
      };
    });
}

/** A non-empty string property, trimmed. Objects and lists are never labels. */
function frontmatterText(
  frontmatter: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = frontmatter?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Frontmatter tags only: a single string or a list of strings. */
function frontmatterTags(
  frontmatter: Record<string, unknown> | undefined,
): string[] {
  const key = tagsPropertyKey(Object.keys(frontmatter ?? {}));
  const tags = key === undefined ? undefined : frontmatter![key];
  if (typeof tags === "string" && tags.trim()) {
    return [tags.trim()];
  }
  if (!Array.isArray(tags)) {
    return [];
  }
  return tags.flatMap((tag) =>
    typeof tag === "string" && tag.trim() ? [tag.trim()] : [],
  );
}

/** Body links/embeds plus frontmatter wikilinks (Obsidian graph includes both). */
function noteLinks(metadata: NoteMetadata) {
  return [...metadata.links, ...metadata.embeds, ...metadata.frontmatterLinks];
}

/**
 * The other note of the scope a link names, if any: a link to the note itself,
 * to nothing, to another kind of file or out of the scope draws no edge.
 */
function linkedNote(
  input: {
    resolve(
      linktext: string,
      sourcePath: string,
      syntax: LinkSyntax,
    ): ResolvedTarget;
  },
  sourcePath: string,
  link: ReturnType<typeof noteLinks>[number],
  nodes: Map<string, NoteNode>,
): string | undefined {
  const linktext = linkpathOf(link);
  if (!linktext) {
    return undefined;
  }
  const { status, path } = input.resolve(
    linktext,
    sourcePath,
    linkSyntax(link),
  );
  if (status === "missing" || !path || path === sourcePath) {
    return undefined;
  }
  return extensionOf(path) === "md" && nodes.has(path) ? path : undefined;
}

function recordLink(
  source: string,
  target: string,
  counts: Map<string, number>,
  neighbours: Map<string, Set<string>>,
): void {
  const key = `${source}\0${target}`;
  counts.set(key, (counts.get(key) ?? 0) + 1);
  neighbours.get(source)?.add(target);
  neighbours.get(target)?.add(source);
}

function edgesFrom(counts: Map<string, number>): NoteEdge[] {
  return [...counts].map(([key, count]) => {
    const [source = "", target = ""] = key.split("\0");
    return { id: `${source}->${target}`, source, target, count };
  });
}
