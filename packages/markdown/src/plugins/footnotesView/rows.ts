import type { Footnotes } from "../../markdown/metadata/footnotes";

/** The longest first line a row shows; the tooltip holds the whole text. */
const LABEL_LENGTH = 120;

/** One footnote of a note, as the Footnotes view lists it. */
export interface FootnoteRow {
  /**
   * Distinct within the note: a definition by its label and, as two may share
   * one, its place among the definitions with that label; an inline footnote
   * by its number. Inserting one definition leaves the others' keys, so VS
   * Code keeps their rows' expansion and selection.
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
  const occurrences = new Map<string, number>();
  const named = footnotes.definitions.map((note): FootnoteRow => ({
    key: `d${definitionKey(note.label, occurrences)}`,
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

/** `label`, then `label#2` for the second definition with that label, and so on. */
function definitionKey(
  label: string,
  occurrences: Map<string, number>,
): string {
  const occurrence = (occurrences.get(label) ?? 0) + 1;
  occurrences.set(label, occurrence);
  return occurrence === 1 ? `:${label}` : `:${label}#${occurrence}`;
}

/** The row's title: its number and the first line of its text. */
export function rowLabel(row: FootnoteRow): string {
  const line = row.text.split("\n", 1)[0]!.trim();
  const clipped =
    line.length > LABEL_LENGTH ? `${line.slice(0, LABEL_LENGTH - 1)}…` : line;
  return row.number === undefined ? clipped : `${row.number}. ${clipped}`;
}

/** Where each line of `text` starts. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (
    let at = text.indexOf("\n");
    at !== -1;
    at = text.indexOf("\n", at + 1)
  ) {
    starts.push(at + 1);
  }
  return starts;
}

/** The 1-based line of an offset, given the text's `lineStarts`. */
export function lineAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle]! <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low + 1;
}
