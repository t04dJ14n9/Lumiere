import { headingTitle } from "./heading-title";
import { Text } from "@codemirror/state";
import { parseMarkdown, markdownParser } from "../dialect/parser";
import { frontmatter } from "../properties";
import { validTag } from "../tags/grammar";
import { footnoteRegistry, type Footnote } from "./footnote-extract";
import { frontmatterLinks } from "./frontmatter";
import { extractHeadings, headingText } from "./heading-extract";
import { extractBlocks } from "./block-extract";
import { linkReferences, MetadataCollector } from "./collect";
import { positionIn } from "./position";
import { inSourceOffsets, withoutCarriageReturns } from "./source-offsets";
import type { NoteMetadata } from "./types";
export type {
  NoteMetadata,
  Position,
  SourcePosition,
  LinkMetadata,
} from "./types";
const cache = new WeakMap<Text, NoteMetadata>();
/** One full-document parse, shared with editor indexes through the immutable Text key. */
export function metadata(input: string | Text): NoteMetadata {
  if (typeof input === "string" && input.includes("\r\n")) {
    // Lezer and the extractors end lines at `\n` and would keep each `\r` as
    // text, so a CRLF note is read as its LF text and its offsets moved back
    // into the file's own. Not through `metadata(text)`: a `\r` left before a
    // line break is text, and would be read as part of a CRLF again.
    const { text, toSource } = withoutCarriageReturns(input);
    return inSourceOffsets(
      extractMetadata(Text.of(text.split("\n"))),
      input,
      toSource,
    );
  }
  const doc = typeof input === "string" ? Text.of(input.split("\n")) : input;
  const cached = cache.get(doc);
  if (cached) {
    return cached;
  }
  const result = extractMetadata(doc);
  cache.set(doc, result);
  return result;
}

function extractMetadata(doc: Text): NoteMetadata {
  const source = doc.toString();
  const tree = parseMarkdown(doc);
  const position = positionIn(doc);
  const header = frontmatter(source);
  const result: NoteMetadata = {
    links: [],
    embeds: [],
    tags: [],
    headings: extractHeadings(source, tree).map((h) => {
      const block = source.slice(h.from, h.to);
      const title = headingTitle(block);
      const written = headingText(block);
      return {
        ...h,
        heading: h.label,
        ...(title && title !== h.label && { title }),
        ...(written !== h.label && { written }),
        position: position(h.from, h.to),
      };
    }),
    sections: [],
    blocks: Object.create(null) as NoteMetadata["blocks"],
    footnotes: footnoteRegistry(doc, tree),
    listItems: [],
    ...(header && { frontmatter: header.values }),
    frontmatterLinks: [],
    aliases: [],
  };
  const collector = new MetadataCollector(
    result,
    position,
    linkReferences(source, tree),
  );
  collector.collect({ text: source, syntax: tree });
  collectDefinitions(collector, result.footnotes.definitions);
  result.blocks = extractBlocks(source, tree, position);
  const properties = header?.values ?? {};
  const written = properties[tagsKey(properties) ?? "tags"];
  for (const value of frontmatterTagValues(written)) {
    // Obsidian trims before it drops the `#`: `" #a "` is the tag `a`, and
    // `"# a"` is none.
    const tag =
      typeof value === "string" ? value.trim().replace(/^#/, "") : undefined;
    if (validTag(tag)) {
      result.tags.push({ tag, position: position(0, header!.end) });
    }
  }
  result.aliases = aliasValues(
    header?.values?.aliases ?? header?.values?.alias,
  );
  result.frontmatterLinks = frontmatterLinks(source, position, header?.yaml);
  return result;
}

/** The frontmatter key read as tags, as in Obsidian: `tags` in any case. */
export function tagsKey(
  properties: Record<string, unknown>,
): string | undefined {
  return Object.keys(properties).find((key) => key.toLowerCase() === "tags");
}

function aliasValues(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return typeof value === "string" ? [value] : [];
}

function collectDefinitions(
  collector: MetadataCollector,
  definitions: Footnote[],
): void {
  // Definition bodies have their indentation removed; map all nested metadata back.
  for (const note of definitions) {
    collector.collect({
      text: note.text,
      syntax: markdownParser.parse(note.text),
      map: (offset) => {
        const segment = note.segments?.find(
          (s) => offset >= s.offset && offset <= s.offset + s.to - s.from,
        );
        return segment ? segment.from + offset - segment.offset : note.from;
      },
      inDefinition: true,
    });
  }
}

function frontmatterTagValues(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }
  return typeof value === "string" ? [value] : [];
}
