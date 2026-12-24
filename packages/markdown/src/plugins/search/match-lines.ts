import type { Hit, SearchMatch } from "../../markdown/search/evaluate";
import type { Range } from "../../markdown/search/compare";
import type { Mark, MatchRow, ResultDetails } from "./protocol";
import { NOTE_ROW_LIMIT, ROW_TEXT_LIMIT } from "./limits";

/** How much of a line a row keeps before its match, and after it. */
const AROUND = 100;
const DOTS = "...";

type PropertyHit = Extract<Hit, { at: "property" }>;

/**
 * A matching document's result: its rows, the count of its matches, and the
 * marks for its path. All of them come from the places the query's
 * evaluation found.
 */
export function resultDetails(
  match: SearchMatch,
  kind: "markdown" | "canvas" | "base" | "file",
): ResultDetails {
  const stretches: Range[] = [];
  const empty = new Set<number>();
  const inName: Range[] = [];
  const inPath: Range[] = [];
  const properties: PropertyHit[] = [];
  for (const hit of match.hits) {
    if (hit.at === "property") {
      properties.push(hit);
    } else if (hit.at === "name") {
      inName.push([match.nameStart + hit.from, match.nameStart + hit.to]);
    } else if (hit.at === "path") {
      inPath.push([hit.from, hit.to]);
    } else if (hit.at === "text" && hit.to > hit.from) {
      stretches.push([hit.from, hit.to]);
    } else if (hit.at === "text") {
      empty.add(hit.from);
    }
  }
  const text = merged(stretches);
  const inText = [...text, ...[...empty].map((at): Range => [at, at])].sort(
    (a, b) => a[0] - b[0] || a[1] - b[1],
  );
  const { rows: propertyRows, count: inProperties } =
    propertyMatches(properties);
  const lines = textLines(match.text, inText);
  // Only the rows that are shown are built; the others are just counted.
  const rows = [
    ...propertyRows,
    ...lines
      .slice(0, Math.max(0, NOTE_ROW_LIMIT - propertyRows.length))
      .map((line) => textRow(match, line, kind)),
  ].slice(0, NOTE_ROW_LIMIT);
  const hidden = propertyRows.length + lines.length - rows.length;
  const byPath = merged(inPath);
  const pathMarks = merged([...byPath, ...inName]).map(asMark);
  // Obsidian counts no match of a canvas card, nor one in a file's name.
  const count =
    (kind === "canvas" ? 0 : inText.length) + inProperties + byPath.length;
  return {
    ...(count > 0 && { count }),
    ...(rows.length > 0 && { rows }),
    ...(hidden > 0 && { hiddenRows: hidden }),
    ...(pathMarks.length > 0 && { pathMarks }),
    ...(byPath.length > 0 && { wholePath: true }),
  };
}

const asMark = ([from, to]: Range): Mark => ({ from, to });

/** Stretches that overlap or touch are one. */
function merged(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const [from, to] of ranges.sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) {
      last[1] = Math.max(last[1], to);
    } else {
      out.push([from, to]);
    }
  }
  return out;
}

/**
 * One row per property, those of a later term first. Each term counts its own
 * matches in a value, or 1 when it marks nothing.
 */
function propertyMatches(hits: readonly PropertyHit[]): {
  rows: MatchRow[];
  count: number;
} {
  const terms = [...new Set(hits.map((hit) => hit.term))];
  const properties = new Map<
    string,
    { hit: PropertyHit; rank: number; marks: Map<unknown, Range[]> }
  >();
  for (const hit of hits) {
    let property = properties.get(hit.name);
    if (!property) {
      property = { hit, rank: 0, marks: new Map() };
      properties.set(hit.name, property);
    }
    property.rank = Math.max(property.rank, terms.indexOf(hit.term));
    const marks = property.marks.get(hit.term) ?? [];
    property.marks.set(hit.term, marks.concat(hit.marks));
  }
  let count = 0;
  const rows = [...properties.values()]
    .sort((a, b) => b.rank - a.rank || a.hit.order - b.hit.order)
    .map(({ hit, marks }): MatchRow => {
      for (const ofTerm of marks.values()) {
        count += merged(ofTerm.slice()).length || 1;
      }
      const text = hit.text.slice(0, ROW_TEXT_LIMIT);
      const shown = merged([...marks.values()].flat())
        .filter(([from]) => from < text.length)
        .map(([from, to]) => asMark([from, Math.min(to, text.length)]));
      return {
        property: hit.name,
        text: text.length < hit.text.length ? text + DOTS : text,
        ...(shown.length > 0 && { marks: shown }),
      };
    });
  return { rows, count };
}

/** A stretch of the content shown as one row, and the matches it holds. */
interface Line {
  start: number;
  end: number;
  isCutBefore: boolean;
  isCutAfter: boolean;
  matches: Range[];
}

/**
 * The stretch each row shows, for the matches in order. A match that starts
 * before the current row ends joins it, lengthening it if it runs past the
 * end; any other starts a row of its own.
 */
function textLines(text: string, matches: readonly Range[]): Line[] {
  const lines: Line[] = [];
  // The note's line that the last new row began in. Matches come in order, so
  // a long line's ends are found once, not once per row.
  let first = { start: 0, end: -1 };
  for (const match of matches) {
    const line = lines.at(-1);
    if (!line || match[0] >= line.end) {
      if (match[0] > first.end) {
        first = lineAt(text, match[0]);
      }
      lines.push(lineAround(text, first, match));
      continue;
    }
    line.matches.push(match);
    if (match[1] > line.end) {
      line.end = Math.min(match[1], line.start + ROW_TEXT_LIMIT);
      line.isCutAfter = line.end < match[1];
    }
  }
  return lines;
}

function textRow(
  { text, toSource }: SearchMatch,
  line: Line,
  kind: string,
): MatchRow {
  return {
    ...row(text, line),
    // A canvas row has no place to open at: its offsets are not the file's.
    ...(kind !== "canvas" && { offset: toSource(line.matches[0]![0]) }),
  };
}

/** Where the line holding `at` starts and ends. */
function lineAt(text: string, at: number): { start: number; end: number } {
  const start = at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
  return { start, end: lineEndFrom(text, at) };
}

function lineEndFrom(text: string, at: number): number {
  const newline = text.indexOf("\n", at);
  return newline < 0 ? text.length : newline;
}

/**
 * The line that holds a match (every line of one that spans several), at most
 * `AROUND` characters to each side of it, never halving a surrogate pair.
 * `first` is the line it starts in.
 */
function lineAround(
  text: string,
  first: { start: number; end: number },
  [from, to]: Range,
): Line {
  const lineEnd = to - 1 <= first.end ? first.end : lineEndFrom(text, to - 1);
  const isCutBefore = from - first.start >= AROUND;
  let start = isCutBefore ? from - AROUND : first.start;
  if (/^[\udc00-\udfff]/.test(text.charAt(start))) {
    start++;
  }
  let isCutAfter = lineEnd - to >= AROUND;
  let end = isCutAfter ? to + AROUND : lineEnd;
  if (end - start > ROW_TEXT_LIMIT) {
    end = start + ROW_TEXT_LIMIT;
    isCutAfter = true;
  }
  if (/[\ud800-\udbff]/.test(text.charAt(end - 1))) {
    end--;
  }
  return { start, end, isCutBefore, isCutAfter, matches: [[from, to]] };
}

function row(text: string, line: Line): MatchRow {
  const before = line.isCutBefore ? DOTS : "";
  const shift = before.length - line.start;
  const marks = line.matches
    .map(([from, to]) => asMark([from, Math.min(to, line.end)]))
    .filter(({ from, to }) => to > from)
    .map(({ from, to }) => asMark([from + shift, to + shift]));
  return {
    text:
      before + text.slice(line.start, line.end) + (line.isCutAfter ? DOTS : ""),
    ...(marks.length > 0 && { marks }),
  };
}
