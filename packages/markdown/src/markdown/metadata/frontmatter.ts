import type { Document } from "yaml";
import { headerParts } from "../properties/header-parts";
import { loadYaml } from "../properties/load-yaml";
import { markdownParser } from "../dialect/parser";
import { linkDestination, wikiTarget } from "../html/helpers";
import type { NoteMetadata, Position } from "./types";

export type FrontmatterYaml = {
  body: string;
  document: Document;
  offset: number;
};

/** A string value in the frontmatter, with its YAML quoting style. */
export interface FrontmatterScalar {
  /** Dotted property path, `list.0` for a list item. */
  key: string;
  /** Source offsets of the scalar, quotes included. */
  from: number;
  to: number;
  /** `yaml`'s scalar type: `PLAIN`, `QUOTE_SINGLE`, `QUOTE_DOUBLE`, `BLOCK_…`. */
  style: string;
  value: string;
}

/**
 * Every string value of the frontmatter, never comments or keys, with
 * offsets into the note's source. Pass `parsed` from `frontmatter().yaml` to
 * skip a second `parseDocument` on the cold metadata path.
 */
export function frontmatterScalars(
  source: string,
  parsed?: FrontmatterYaml,
): FrontmatterScalar[] {
  const yaml = parsed ?? parseFrontmatterYaml(source);
  if (!yaml) {
    return [];
  }
  const { isMap, isSeq, isScalar } = loadYaml();
  const offset = yaml.offset;
  const scalars: FrontmatterScalar[] = [];
  function visit(node: unknown, key: string, depth: number): void {
    if (depth > 64) {
      return;
    }
    if (isMap(node)) {
      for (const pair of node.items) {
        if (isScalar(pair.key)) {
          visit(
            pair.value,
            key ? `${key}.${String(pair.key.value)}` : String(pair.key.value),
            depth + 1,
          );
        }
      }
    } else if (isSeq(node)) {
      node.items.forEach((item, index) =>
        visit(item, `${key}.${index}`, depth + 1),
      );
    } else if (isScalar(node) && typeof node.value === "string" && node.range) {
      scalars.push({
        key,
        from: offset + node.range[0],
        to: offset + node.range[1],
        style: node.type ?? "PLAIN",
        value: node.value,
      });
    }
  }
  visit(yaml.document.contents, "", 0);
  return scalars;
}

/**
 * The text a link's source span stands for inside a quoted scalar: `''` is
 * one `'` in single quotes, and `\"` one `"` in double quotes. Plain and
 * block scalars take their text as written.
 */
export function decodeScalarText(raw: string, style: string): string {
  if (style === "QUOTE_SINGLE") {
    return raw.replace(/''/g, "'");
  }
  if (style === "QUOTE_DOUBLE") {
    return raw.replace(/\\(["\\/])/g, "$1");
  }
  return raw;
}

/** The inverse of `decodeScalarText`, for text written into a scalar. */
export function encodeScalarText(text: string, style: string): string {
  if (style === "QUOTE_SINGLE") {
    return text.replace(/'/g, "''");
  }
  if (style === "QUOTE_DOUBLE") {
    return text.replace(/[\\"]/g, (character) => `\\${character}`);
  }
  return text;
}

/**
 * Wikilinks in frontmatter values; ranges keep their source offsets, and a
 * link in a quoted value names the file its decoded text does (`'[[Bob''s]]'`
 * links to `Bob's`).
 */
export function frontmatterLinks(
  source: string,
  position: (from: number, to: number) => Position,
  parsed?: FrontmatterYaml,
): NoteMetadata["frontmatterLinks"] {
  const links: NoteMetadata["frontmatterLinks"] = [];
  for (const scalar of frontmatterScalars(source, parsed)) {
    const raw = source.slice(scalar.from, scalar.to);
    links.push(...markdownPropertyLinks(scalar, source, position));
    // When code spans are possible, only the parsed link nodes are links.
    if (scalar.value.includes("`")) {
      continue;
    }
    for (const match of raw.matchAll(/!?\[\[([^\]\n]+)\]\]/g)) {
      const from = scalar.from + match.index;
      links.push({
        key: scalar.key,
        link: wikiTarget(decodeScalarText(match[1]!, scalar.style)).target,
        original: match[0],
        position: position(from, from + match[0].length),
      });
    }
  }
  return links;
}

/** A rewritten wikilink may now have a percent-encoded Markdown destination. */
function markdownPropertyLinks(
  scalar: FrontmatterScalar,
  source: string,
  position: (from: number, to: number) => Position,
): NoteMetadata["frontmatterLinks"] {
  const parseWiki = scalar.value.includes("`") && scalar.value.includes("[[");
  if (!parseWiki && !scalar.value.includes("](")) {
    return [];
  }
  const links: NoteMetadata["frontmatterLinks"] = [];
  const text = scalar.value;
  const rawOffset = linkOffsetMapping(source, scalar);
  markdownParser.parse(text).iterate({
    enter(node) {
      const wiki =
        parseWiki && (node.name === "WikiLink" || node.name === "WikiEmbed");
      const url =
        (node.name === "Link" || node.name === "Image") &&
        node.node.getChild("URL");
      if (!wiki && !url) {
        return;
      }
      const from = rawOffset(node.from);
      const to = rawOffset(node.to);
      if (from === undefined || to === undefined) {
        return;
      }
      const original = source.slice(from, to);
      links.push({
        key: scalar.key,
        link: url
          ? linkDestination(text.slice(url.from, url.to))
          : wikiTarget(
              text.slice(
                node.from + (node.name === "WikiEmbed" ? 3 : 2),
                node.to - 2,
              ),
            ).target,
        original,
        position: position(from, to),
      });
      return false;
    },
  });
  return links;
}

/** Map Markdown node boundaries in the decoded value back to YAML source. */
function linkOffsetMapping(
  source: string,
  scalar: FrontmatterScalar,
): (offset: number) => number | undefined {
  const raw = source.slice(scalar.from, scalar.to);
  const start = raw.indexOf(encodeScalarText(scalar.value, scalar.style));
  if (start >= 0) {
    return (offset) =>
      scalar.from +
      start +
      encodeScalarText(scalar.value.slice(0, offset), scalar.style).length;
  }
  // Folding, indentation and YAML escapes can change the length of a prefix.
  // Decode once with each possible link boundary marked, including literals.
  const boundaries = new Set<number>();
  for (const match of raw.matchAll(/[![\])]/gu)) {
    const closes = match[0] === "]" || match[0] === ")";
    boundaries.add(scalar.from + match.index + Number(closes));
  }
  const ranges = Array.from(boundaries, (from) => ({ from, to: from }));
  const parts = markedScalarParts(source, scalar, ranges);
  const offsets = new Map<number, number>();
  if (parts && parts.join("") === scalar.value) {
    let offset = 0;
    for (const [index, range] of ranges.entries()) {
      offset += parts[index]!.length;
      offsets.set(offset, range.from);
    }
  }
  return (offset) => offsets.get(offset);
}

/** Decode a property around exact, ordered source ranges. The returned pieces
 * contain all the text between those ranges, including identically written
 * examples elsewhere in the same value. */
export function markedScalarParts(
  source: string,
  scalar: FrontmatterScalar,
  ranges: readonly { from: number; to: number }[],
): string[] | undefined {
  let marker = "LumiereLink";
  while (scalar.value.includes(marker)) {
    marker += "_";
  }
  let cursor = scalar.from;
  let marked = source.slice(0, cursor);
  for (const range of ranges) {
    marked += source.slice(cursor, range.from) + marker;
    cursor = range.to;
  }
  const decoded = frontmatterScalars(marked + source.slice(cursor)).find(
    (candidate) => candidate.from === scalar.from,
  );
  const parts = decoded?.value.split(marker);
  return parts?.length === ranges.length + 1 ? parts : undefined;
}

function parseFrontmatterYaml(source: string): FrontmatterYaml | undefined {
  const header = headerParts(source);
  if (!header) {
    return undefined;
  }
  const { parseDocument } = loadYaml();
  const document = parseDocument(header.body, { uniqueKeys: true });
  if (document.errors.length) {
    return undefined;
  }
  return { body: header.body, document, offset: header.offset };
}
