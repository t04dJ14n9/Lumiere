import { lowerBound } from "../../shared/positions";
import { mapFootnotes } from "./footnote-extract";
import type { LinkMetadata, NoteMetadata, Position, Positioned } from "./types";

/**
 * `source` with its CRLF line breaks written as LF, and the way from an
 * offset in that text back to `source`: a line's end stays before its `\r`.
 */
export function withoutCarriageReturns(source: string): {
  text: string;
  toSource: (offset: number) => number;
} {
  const shortenedBreaks: number[] = [];
  const text = source.replace(/\r\n/g, (_match, at: number) => {
    shortenedBreaks.push(at - shortenedBreaks.length);
    return "\n";
  });
  return {
    text,
    toSource: (offset) => offset + lowerBound(shortenedBreaks, offset),
  };
}

/**
 * `note`, extracted from `source`'s LF-normalized text, with every offset
 * moved into `source` by `toSource`. Lines and columns stay as they are: a
 * removed `\r` only ever ends a line.
 */
export function inSourceOffsets(
  note: NoteMetadata,
  source: string,
  toSource: (offset: number) => number,
): NoteMetadata {
  const position = ({ start, end }: Position): Position => ({
    start: { ...start, offset: toSource(start.offset) },
    end: { ...end, offset: toSource(end.offset) },
  });
  const placed = <T extends Positioned>(item: T): T => ({
    ...item,
    position: position(item.position),
  });
  // A link that spans lines is written as the file has it. One in a footnote
  // definition is not its source text even in an LF note (the definition's
  // indentation is removed), so it stays as it was read.
  const placedLink = <T extends LinkMetadata>(link: T): T => {
    const moved = placed(link);
    const written = source.slice(
      moved.position.start.offset,
      moved.position.end.offset,
    );
    return link.original.includes("\n") &&
      written.replaceAll("\r\n", "\n") === link.original
      ? { ...moved, original: written }
      : moved;
  };
  return {
    ...note,
    links: note.links.map(placedLink),
    embeds: note.embeds.map(placedLink),
    tags: note.tags.map(placed),
    headings: note.headings.map((heading) => ({
      ...placed(heading),
      from: toSource(heading.from),
      to: toSource(heading.to),
      end: toSource(heading.end),
      scope: heading.scope
        .split(":")
        .map((offset) => toSource(Number(offset)))
        .join(":"),
    })),
    sections: note.sections.map(placed),
    blocks: Object.assign(
      Object.create(null) as NoteMetadata["blocks"],
      Object.fromEntries(
        Object.entries(note.blocks).map(([id, block]) => [
          id,
          {
            ...placed(block),
            from: toSource(block.from),
            to: toSource(block.to),
          },
        ]),
      ),
    ),
    footnotes: mapFootnotes(note.footnotes, toSource),
    listItems: note.listItems.map(placed),
    frontmatterLinks: note.frontmatterLinks.map(placedLink),
  };
}
