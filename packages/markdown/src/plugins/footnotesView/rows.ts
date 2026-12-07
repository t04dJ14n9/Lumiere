import type { Footnotes } from "../../markdown/metadata/footnotes";

/** The longest first line a row shows; the tooltip holds the whole text. */
const LABEL_LENGTH = 120;

/** One footnote of a note, as the Footnotes view lists it. */
export interface FootnoteRow {
  /**
   * Distinct within the note: a definition by its place among the note's
   * definitions (two may share a label), an inline footnote by its number.
   */
  key: string;
  /** Undefined for a definition no reference uses. */
  number?: number;
  /** The label as written, `""` for an inline footnote. */
  label: string;
  text: string;
  /** Where a click on the row goes: the definition, or an inline footnote's reference. */
  target: number;
  /** Where the note refers to it, in order. */
  references: readonly number[];
}

/**
 * A note's footnotes in number order, inline ones among them; definitions
 * that nothing references come last, in the note's order. A reference whose
 * definition is missing is not a footnote (the registry drops it), so it has
 * no row.
 */
export function footnoteRows(footnotes: Footnotes): FootnoteRow[] {
  const named = footnotes.definitions.map((note, index): FootnoteRow => ({
    key: `d${index}`,
    ...(note.number === undefined ? {} : { number: note.number }),
    label: note.label,
    text: note.text,
    target: note.marker,
    references: note.references,
  }));
  // Inline footnotes are only in `references`: each is its own reference.
  const inline = [...footnotes.references.values()].flatMap(
    ({ label, number, text, from }): FootnoteRow[] =>
      label === "" && number !== undefined
        ? [
            {
              key: `i${number}`,
              number,
              label,
              text,
              target: from,
              references: [from],
            },
          ]
        : [],
  );
  const numbered = [...named, ...inline]
    .filter((row) => row.number !== undefined)
    .sort((a, b) => a.number! - b.number!);
  return [...numbered, ...named.filter((row) => row.number === undefined)];
}

/** What is written where a row's click lands, so a jump can check it is still there. */
export function markerOf(row: Pick<FootnoteRow, "label">): string {
  return row.label === "" ? "^[" : `[^${row.label}]`;
}

/** The row's title: its number and the first line of its text. */
export function rowLabel(row: FootnoteRow): string {
  const line = row.text.split("\n", 1)[0]!.trim();
  const clipped =
    line.length > LABEL_LENGTH ? `${line.slice(0, LABEL_LENGTH - 1)}…` : line;
  return row.number === undefined ? clipped : `${row.number}. ${clipped}`;
}

/** The 1-based line of each offset in `text`, for offsets in ascending order. */
export function linesAt(text: string, offsets: readonly number[]): number[] {
  let line = 1;
  let scanned = 0;
  return offsets.map((offset) => {
    for (; scanned < offset && scanned < text.length; scanned++) {
      if (text.charCodeAt(scanned) === 10) {
        line++;
      }
    }
    return line;
  });
}
