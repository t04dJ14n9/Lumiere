import type { NoteMetadata } from "../../markdown/metadata";
import { linkpathOf, linkSyntax } from "../../markdown/metadata/linkpaths";
import { tagsPropertyKey } from "../../markdown/tags/grammar";
import {
  folderOf,
  isMarkdownPath,
  nameOf,
  stemOf,
  withoutNoteExtension,
  type LinkSyntax,
} from "../../shared/vault-path";
import { isNoteDot, unresolvedNodeId } from "./neighbourhood";
import { runSteps } from "./steps";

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
  /** The file's name, a Markdown note's without extension, as in Obsidian. */
  title: string;
  /** The `title` property, which only the text filter reads. */
  alternativeTitle?: string;
  description?: string;
  type?: string;
  folder: string;
  tags: readonly string[];
  /** Its metadata is not parsed yet. */
  indexing: boolean;
  /** It links itself, which adds to its size but is no line. */
  selfLinked?: boolean;
  /** A link target that names no file, as Obsidian draws one. */
  missing?: boolean;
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

export interface NoteGraphInput {
  notes: readonly GraphNote[];
  resolve(
    linktext: string,
    sourcePath: string,
    syntax: LinkSyntax,
  ): ResolvedTarget;
}

/** The graph while its notes' links are read. */
interface Building {
  notes: Map<string, NoteNode>;
  missing: Map<string, NoteNode>;
  counts: Map<string, number>;
}

/** Notes linked between two chances to take a turn. */
const NOTES_PER_STEP = 50;

/** Note graph for one vault. Edges are directed and aggregated. */
export function buildNoteGraph(input: NoteGraphInput): NoteGraph {
  return runSteps(noteGraphSteps(input));
}

export function* noteGraphSteps(
  input: NoteGraphInput,
): Generator<void, NoteGraph> {
  const building: Building = {
    notes: new Map(noteNodes(input.notes).map((node) => [node.path, node])),
    missing: new Map(),
    counts: new Map(),
  };
  yield;
  for (let index = 0; index < input.notes.length; index += 1) {
    if (index % NOTES_PER_STEP === NOTES_PER_STEP - 1) {
      yield;
    }
    linkNote(building, input, input.notes[index]!);
  }
  yield;
  return {
    nodes: [...building.notes.values(), ...building.missing.values()],
    edges: edgesFrom(building.counts),
  };
}

function linkNote(
  building: Building,
  input: NoteGraphInput,
  note: GraphNote,
): void {
  const source = building.notes.get(note.path);
  if (!source || !note.metadata) {
    return;
  }
  for (const link of noteLinks(note.metadata)) {
    const target = linkedDot(building, input, source.path, link);
    if (target === source.id) {
      source.selfLinked = true;
    } else if (target !== undefined) {
      const key = `${source.id}\0${target}`;
      building.counts.set(key, (building.counts.get(key) ?? 0) + 1);
    }
  }
}

export function noteNodes(notes: readonly GraphNote[]): NoteNode[] {
  return notes
    .filter((note) => isNoteDot(note.path))
    .map((note) => {
      const frontmatter = note.metadata?.frontmatter;
      const description = frontmatterText(frontmatter, "description");
      const type = frontmatterText(frontmatter, "type");
      const alternativeTitle = frontmatterText(frontmatter, "title");
      const isMarkdown = isMarkdownPath(note.path);
      return {
        id: note.path,
        path: note.path,
        title: isMarkdown ? stemOf(note.path) : nameOf(note.path),
        ...(alternativeTitle ? { alternativeTitle } : {}),
        ...(description ? { description } : {}),
        ...(type ? { type } : {}),
        folder: folderOf(note.path),
        tags: frontmatterTags(frontmatter),
        indexing: isMarkdown && note.metadata === undefined,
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
export function noteLinks(metadata: NoteMetadata) {
  return [...metadata.links, ...metadata.embeds, ...metadata.frontmatterLinks];
}

/** `[[#Heading]]` or `[t](#heading)`: a link to the note it is written in. */
export function isInNoteLink(link: { link: string }): boolean {
  return link.link.startsWith("#");
}

/**
 * The dot a link leads to, if one is drawn: an attachment has none, nor has a
 * file outside the drawing's scope.
 */
function linkedDot(
  building: Building,
  input: NoteGraphInput,
  sourcePath: string,
  link: ReturnType<typeof noteLinks>[number],
): string | undefined {
  if (isInNoteLink(link)) {
    return sourcePath;
  }
  const linktext = linkpathOf(link);
  if (!linktext) {
    return undefined;
  }
  const target = input.resolve(linktext, sourcePath, linkSyntax(link));
  if (target.status === "missing" || !target.path) {
    return missingNode(building, withoutNoteExtension(linktext)).id;
  }
  return building.notes.has(target.path) ? target.path : undefined;
}

/** The one dot all links with this name share. */
function missingNode(building: Building, name: string): NoteNode {
  const id = unresolvedNodeId(name);
  let node = building.missing.get(id);
  if (!node) {
    node = {
      id,
      path: "",
      title: nameOf(name) || name,
      folder: "",
      tags: [],
      indexing: false,
      missing: true,
    };
    building.missing.set(id, node);
  }
  return node;
}

function edgesFrom(counts: Map<string, number>): NoteEdge[] {
  return [...counts].map(([key, count]) => {
    const [source = "", target = ""] = key.split("\0");
    return { id: `${source}->${target}`, source, target, count };
  });
}
