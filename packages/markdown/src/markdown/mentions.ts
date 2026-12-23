import { metadata } from "./metadata";
import {
  isEmbed,
  linkpathOf,
  linkSyntax,
  vaultLinks,
} from "./metadata/linkpaths";
import type { LinkMetadata, Position } from "./metadata";
import { splitLinktext, type LinkSyntax } from "../shared/vault-path";
import { WIDE } from "../shared/fuzzy";

/** One line of context for a mention, shown under its note. */
export interface MentionLine {
  line: number;
  col: number;
  /** Offset of the mention in the note's text. */
  offset: number;
  text: string;
  /** The link's destination after its first `#`, as written, when it has one. */
  fragment?: string;
  /** Previous source line when Obsidian extraContext ("show more context") is on. */
  before?: string;
  /** Next source line when extraContext is on. */
  after?: string;
}

export interface MentionOptions {
  /** Obsidian BacklinkView.extraContext — surround the match with adjacent lines. */
  extraContext?: boolean;
}

const CONTEXT_LENGTH = 200;

/** Lines of `text` whose links resolve to the target, one per link. */
export function linkedLines(
  text: string,
  isTarget: (linkpath: string, syntax: LinkSyntax, embed: boolean) => boolean,
  options: MentionOptions = {},
): MentionLine[] {
  const lines = text.split("\n");
  return vaultLinks(metadata(text))
    .filter((link) =>
      isTarget(linkpathOf(link)!, linkSyntax(link), isEmbed(link)),
    )
    .map((link) => linkedLine(lines, link, options))
    .sort((a, b) => a.offset - b.offset);
}

function linkedLine(
  lines: string[],
  link: LinkMetadata,
  options: MentionOptions,
): MentionLine {
  const line = contextLine(lines, link.position, options.extraContext);
  const { subpath } = splitLinktext(link.link);
  return subpath ? { ...line, fragment: subpath.slice(1) } : line;
}

/**
 * Lines that mention one of the note's names (its basename and aliases) as a
 * whole word outside any link, as Obsidian's **Unlinked mentions**. Each Han
 * or kana character is a word of its own, except that a name of one character
 * must stand apart. Properties are not searched.
 */
export function unlinkedLines(
  text: string,
  names: readonly string[],
  options: MentionOptions = {},
): MentionLine[] {
  return unlinkedSearch(text, options)(names);
}

/**
 * `unlinkedLines` for one text and many sets of names: the text is parsed at
 * most once, and not at all while no name matches it.
 */
export function unlinkedSearch(
  text: string,
  options: MentionOptions = {},
): (names: readonly string[]) => MentionLine[] {
  let parsed: ReturnType<typeof searchable> | undefined;
  return (names) => {
    const words = searchedNames(names);
    const pattern = occursIn(text, words) ? namePattern(words) : undefined;
    const matches = pattern ? [...text.matchAll(pattern)] : [];
    if (matches.length === 0) {
      return [];
    }
    const { skipped, bodyStart, lines } = (parsed ??= searchable(text));
    const mentions: MentionLine[] = [];
    for (const match of matches) {
      const offset = match.index;
      const isInside = skipped.some(
        ([from, to]) => offset >= from! && offset < to!,
      );
      if (offset >= bodyStart && !isInside) {
        mentions.push(
          contextLine(lines, positionAt(lines, offset), options.extraContext),
        );
      }
    }
    return mentions.sort((a, b) => a.offset - b.offset);
  };
}

/** Where a text can hold a mention: its lines, past properties, outside links. */
function searchable(text: string) {
  const note = metadata(text);
  return {
    skipped: [...note.links, ...note.embeds].map((link) => [
      link.position.start.offset,
      link.position.end.offset,
    ]),
    bodyStart: note.frontmatter ? frontmatterEnd(text) : 0,
    lines: text.split("\n"),
  };
}

/** The names worth looking for, longest first so that it wins at a position. */
function searchedNames(names: readonly string[]): string[] {
  return names
    .map((name) => name.trim())
    .filter((name) => name.length > 0)
    .sort((a, b) => b.length - a.length);
}

/**
 * Whether any name is in the text at all, ignoring case as `namePattern` does.
 * That pattern opens with a lookbehind, which is tried at every position: over
 * every name of a vault it blocks for seconds, and this far cheaper test rules
 * out almost all of them.
 */
function occursIn(text: string, names: readonly string[]): boolean {
  return (
    names.length > 0 &&
    new RegExp(names.map(escaped).join("|"), "iu").test(text)
  );
}

function namePattern(names: readonly string[]): RegExp {
  return new RegExp(names.map(wholeWord).join("|"), "giu");
}

function escaped(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const LETTER = "[\\p{L}\\p{N}]";
/** A letter or digit that makes one word with the one beside it. */
const JOINING = `(?!${WIDE.source})${LETTER}`;

/** `name` as a pattern that does not match inside a longer word. */
function wholeWord(name: string): string {
  const chars = [...name];
  const literal = escaped(name);
  if (chars.length === 1) {
    return `(?<!${LETTER})${literal}(?!${LETTER})`;
  }
  const before = WIDE.test(chars[0]!) ? "" : `(?<!${JOINING})`;
  const after = WIDE.test(chars.at(-1)!) ? "" : `(?!${JOINING})`;
  return `${before}${literal}${after}`;
}

function frontmatterEnd(text: string): number {
  const match = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\r?(?:\n|$)/.exec(text);
  return match ? match[0].length : 0;
}

function positionAt(lines: string[], offset: number): Position {
  let line = 0;
  let start = 0;
  while (line < lines.length - 1 && start + lines[line]!.length + 1 <= offset) {
    start += lines[line]!.length + 1;
    line++;
  }
  const point = { line, col: offset - start, offset };
  return { start: point, end: point };
}

function contextLine(
  lines: string[],
  position: Position,
  extraContext = false,
): MentionLine {
  const { line, col, offset } = position.start;
  const raw = (lines[line] ?? "").replace(/\r$/, "");
  const mention: MentionLine = {
    line,
    col,
    offset,
    text: trimContext(raw, col),
  };
  if (extraContext) {
    if (line > 0) {
      mention.before = trimAdjacent(lines[line - 1]!);
    }
    if (line + 1 < lines.length) {
      mention.after = trimAdjacent(lines[line + 1]!);
    }
  }
  return mention;
}

function trimAdjacent(line: string): string {
  const text = line.replace(/\r$/, "").trim();
  if (text.length <= CONTEXT_LENGTH) {
    return text;
  }
  return `${text.slice(0, CONTEXT_LENGTH).trim()}…`;
}

/** Keep the mention visible when the line is long. */
function trimContext(line: string, col: number): string {
  const text = line.trim();
  if (text.length <= CONTEXT_LENGTH) {
    return text;
  }
  const start = Math.max(0, col - CONTEXT_LENGTH / 2);
  return `…${line.slice(start, start + CONTEXT_LENGTH).trim()}…`;
}
