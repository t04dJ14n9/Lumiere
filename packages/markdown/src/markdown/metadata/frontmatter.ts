import type { Document } from "yaml";
import { headerParts } from "../properties/header-parts";
import { loadYaml } from "../properties/load-yaml";
import { markdownParser } from "../dialect/parser";
import { linkDestination } from "../html/helpers";
import { isExternalLink } from "../../shared/vault-path";
import { wikiLinkFields } from "./collect";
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
 * The property values that are wholly one link, outer spaces aside: a
 * wikilink, or a Markdown link to a place in the vault. As in Obsidian, an
 * embed or a link inside other text is none. Every reader of property links
 * takes them from here. `original` and the position are the link's source
 * inside the value's quotes; the target and shown text are the decoded
 * value's (`'[[Bob''s]]'` links to `Bob's`). A wikilink that shows its target
 * has no `displayText`.
 */
export function frontmatterLinks(
  source: string,
  position: (from: number, to: number) => Position,
  parsed?: FrontmatterYaml,
): NoteMetadata["frontmatterLinks"] {
  return frontmatterScalars(source, parsed).flatMap((scalar) => {
    const link = wholeLink(scalar.value.trim());
    if (!link) {
      return [];
    }
    const raw = source.slice(scalar.from, scalar.to);
    // A block scalar's header line may hold brackets in a comment.
    const body = scalar.style.startsWith("BLOCK") ? raw.indexOf("\n") : 0;
    const from = raw.indexOf("[", body);
    const closing = link.original.endsWith(")") ? ")" : "]]";
    const to = raw.lastIndexOf(closing) + closing.length;
    // Brackets written as YAML escapes have no source to point at.
    if (from < 0 || to <= from) {
      return [];
    }
    return [
      {
        ...link,
        key: scalar.key,
        original: raw.slice(from, to),
        position: position(scalar.from + from, scalar.from + to),
      },
    ];
  });
}

/** The link that all of `value` is, read as the note's body reads one. */
function wholeLink(
  value: string,
): { link: string; original: string; displayText?: string } | undefined {
  // Every link starts and ends so: no other value is parsed.
  if (!value.startsWith("[") || !/(?:\]\]|\))$/.test(value)) {
    return undefined;
  }
  const node = markdownParser.parse(value).topNode.firstChild?.firstChild;
  if (!node || node.from !== 0 || node.to !== value.length) {
    return undefined;
  }
  if (node.name === "WikiLink") {
    const { link, displayText } = wikiLinkFields(value.slice(2, -2));
    return {
      link,
      original: value,
      ...(displayText !== link && { displayText }),
    };
  }
  const url = node.name === "Link" ? node.getChild("URL") : null;
  const link = url ? linkDestination(value.slice(url.from, url.to)) : "";
  if (!link || isExternalLink(link)) {
    return undefined;
  }
  const displayText = /^\[(.*)\]\(/s.exec(value)![1]!;
  return { link, original: value, displayText };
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
