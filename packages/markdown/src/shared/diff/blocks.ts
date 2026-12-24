import { isSeparator } from "./table-delimiter";
import { diffSequences } from "./myers";
import type { Run } from "./myers";
import { splitLines, wordDiff } from "./lines";
import type { WordBudget } from "./lines";
import { overlaps, protectedRanges } from "./protect";
import { codeSpans } from "./spans";
import { fencedRanges } from "./fences";
import { splitBlocks } from "./split";
import type { Block, BlockKind, SplitOptions } from "./split";
import { pairBlocks } from "./pair";
import type { Segment } from "./lines";

export { isSeparator } from "./table-delimiter";
export { splitBlocks } from "./split";
export type { Block, BlockKind, SplitOptions } from "./split";

/** One row of a rendered diff: a block on either side, or both. */
export interface BlockRow {
  readonly kind: "equal" | "modified" | "added" | "deleted";
  readonly before?: Block;
  readonly after?: Block;
}

/** Align the blocks of two texts; replaced runs pair alike blocks (./pair). */
export function alignBlocks(
  before: string,
  after: string,
  options: SplitOptions = {},
): BlockRow[] {
  const a = splitBlocks(before, options);
  const b = splitBlocks(after, options);
  const rows: BlockRow[] = [];
  const runs = diffSequences(a, b, (x, y) => x.text === y.text);
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r]!;
    if (run.type === "equal") {
      for (let k = 0; k < run.aTo - run.aFrom; k++) {
        rows.push({
          kind: "equal",
          before: a[run.aFrom + k]!,
          after: b[run.bFrom + k]!,
        });
      }
      continue;
    }
    // Gather a delete/insert pair into one replacement.
    let removed = run.type === "delete" ? a.slice(run.aFrom, run.aTo) : [];
    let added = run.type === "insert" ? b.slice(run.bFrom, run.bTo) : [];
    const next = runs[r + 1];
    if (next && next.type !== "equal" && next.type !== run.type) {
      if (next.type === "delete") {
        removed = a.slice(next.aFrom, next.aTo);
      } else {
        added = b.slice(next.bFrom, next.bTo);
      }
      r++;
    }
    rows.push(...pairBlocks(removed, added));
  }
  return rows;
}

/** Text a run can be wrapped in inline HTML without breaking Markdown syntax. */
const PLAIN = /^[\p{L}\p{N}\s.,;:!?'"()%/+\-\u2013\u2014]+$/u;

export const DEL_CLASS = "mw-gd-del";
export const INS_CLASS = "mw-gd-ins";

/**
 * One side of a word diff as Markdown: changed plain-text runs on this side
 * are wrapped in `<del>`/`<ins>`. Runs that contain Markdown syntax are left
 * bare (the block is still marked as changed), so the diff never breaks the
 * rendering of emphasis, links or table pipes.
 */
/** Longest side text `markSide` marks; longer sides are returned unmarked. */
const MAX_MARK_CHARS = 200_000;

export function markSide(
  segments: readonly Segment[],
  side: "before" | "after",
): string {
  const own = side === "before" ? "delete" : "insert";
  const tag = side === "before" ? "del" : "ins";
  const cls = side === "before" ? DEL_CLASS : INS_CLASS;
  const sideText = segments
    .filter((segment) => segment.type === "equal" || segment.type === own)
    .map((segment) => segment.text)
    .join("");
  if (sideText.length > MAX_MARK_CHARS) {
    // Past the admission limit: the side as it is, before any scan.
    return sideText;
  }
  const guarded = overlaps(
    protectedRanges(sideText).concat(
      codeSpans(sideText),
      fencedRanges(sideText),
    ),
  );
  let out = "";
  let at = 0;
  for (const segment of segments) {
    if (segment.type === "equal") {
      out += segment.text;
      at += segment.text.length;
    } else if (segment.type === own) {
      // Split off surrounding whitespace by length, not by a regex (a lazy
      // core with a trailing \s* is quadratic on long inner whitespace).
      const text = segment.text;
      const head = text.length - text.trimStart().length;
      const tail =
        head === text.length ? 0 : text.length - text.trimEnd().length;
      const lead = text.slice(0, head);
      const core = text.slice(head, text.length - tail);
      const trail = text.slice(text.length - tail);
      const from = at + lead.length;
      const to = from + core.length;
      const safe =
        core && PLAIN.test(core) && !core.includes("\n") && !guarded(from, to);
      out += safe
        ? `${lead}<${tag} class="${cls}">${core}</${tag}>${trail}`
        : segment.text;
      at += segment.text.length;
    }
  }
  return out;
}

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * A code, math source or frontmatter block as a one-line HTML block: each
 * source line a span marked kept, removed or added. One line, because a
 * blank line would end a Markdown HTML block.
 */
export function lineBlockHtml(
  before: string | undefined,
  after: string | undefined,
  side: "before" | "after",
  kind: BlockKind,
): string {
  const a = before === undefined ? [] : splitLines(before);
  const b = after === undefined ? [] : splitLines(after);
  const spans: string[] = [];
  for (const run of diffSequences(a, b)) {
    if (run.type === "equal") {
      const lines =
        side === "before"
          ? a.slice(run.aFrom, run.aTo)
          : b.slice(run.bFrom, run.bTo);
      spans.push(...lines.map((line) => span("", line)));
    } else if (run.type === "delete" && side === "before") {
      spans.push(
        ...a
          .slice(run.aFrom, run.aTo)
          .map((line) => span("mw-gd-line-del", line)),
      );
    } else if (run.type === "insert" && side === "after") {
      spans.push(
        ...b
          .slice(run.bFrom, run.bTo)
          .map((line) => span("mw-gd-line-ins", line)),
      );
    }
  }
  return `<pre class="mw-gd-lines mw-gd-${kind}"><code>${spans.join("")}</code></pre>`;
  function span(cls: string, line: string): string {
    return `<span class="mw-gd-line${cls ? ` ${cls}` : ""}">${escapeHtml(line) || "&#8203;"}</span>`;
  }
}

/** Code and frontmatter diff by line; math only when it changed. */
function asLines(row: BlockRow["kind"], kind: string): boolean {
  if (kind === "math") {
    return row === "modified";
  }
  return kind === "code" || kind === "frontmatter";
}

/** A whole table row added or removed: each cell's text marked. */
function markRow(
  line: string,
  side: "before" | "after",
  words?: WordBudget,
): string {
  // Admission first: a row past the limit is not scanned at all.
  if (line.length > MAX_MARK_CHARS) {
    return line;
  }
  if (words && !words.spend(line, "")) {
    return line;
  }
  return line
    .split("|")
    .map((cell) => markCell(cell, side))
    .join("|");
}

/** A cell's text marked. Behind a pipe, a lone "-" is no list marker. */
function markCell(cell: string, side: "before" | "after"): string {
  const segments = side === "before" ? wordDiff(cell, "") : wordDiff("", cell);
  return markSide([{ type: "equal", text: "|" }, ...segments], side).slice(1);
}

/**
 * One side of a changed table, row by row: a rewritten row gets word marks,
 * an added or removed row has every cell marked, so the table stays a table.
 */
function tableSide(
  before: string,
  after: string,
  side: "before" | "after",
  words?: WordBudget,
): string {
  const a = splitLines(before);
  const b = splitLines(after);
  const runs = diffSequences(a, b);
  const out: string[] = [];
  const old = (run: Run) => a.slice(run.aFrom, run.aTo);
  const now = (run: Run) => b.slice(run.bFrom, run.bTo);
  // The delimiter line takes no marks, or the table would not render. It is
  // the second line only: a row of dashes further down is data.
  const marked = (line: string, at: number, mark: () => string) =>
    at === 1 && isSeparator(line) ? line : mark();
  runs.forEach((run, index) => {
    if (run.type === "equal") {
      out.push(...(side === "before" ? old(run) : now(run)));
    } else if (run.type === "delete" && side === "before") {
      const next = runs[index + 1];
      const theirs = next?.type === "insert" ? now(next) : [];
      out.push(
        ...old(run).map((line, i) =>
          marked(line, run.aFrom + i, () =>
            rowLine(line, theirs[i], side, words),
          ),
        ),
      );
    } else if (run.type === "insert" && side === "after") {
      const previous = runs[index - 1];
      const theirs = previous?.type === "delete" ? old(previous) : [];
      out.push(
        ...now(run).map((line, i) =>
          marked(line, run.bFrom + i, () =>
            rowLine(theirs[i], line, side, words),
          ),
        ),
      );
    }
  });
  return out.join("\n");
}

/** A rewritten row's word marks, or a whole added or removed row. */
function rowLine(
  before: string | undefined,
  after: string | undefined,
  side: "before" | "after",
  words?: WordBudget,
): string {
  if (before === undefined || after === undefined) {
    return markRow((before ?? after)!, side, words);
  }
  if (words && !words.spend(before, after)) {
    return side === "before" ? before : after;
  }
  return markSide(wordDiff(before, after), side);
}

/** Both sides of a rewritten block with changed words (or table rows) marked. */
function modifiedSides(
  before: string,
  after: string,
  kind: BlockKind,
  words?: WordBudget,
): { before: string; after: string } {
  if (kind === "table") {
    return {
      before: tableSide(before, after, "before", words),
      after: tableSide(before, after, "after", words),
    };
  }
  if (words && !words.spend(before, after)) {
    // Line-level: the sides as they are, with no word marks.
    return { before, after };
  }
  const segments = wordDiff(before, after);
  return {
    before: markSide(segments, "before"),
    after: markSide(segments, "after"),
  };
}

/** The Markdown each side of a row renders; undefined for an empty side. */
export function rowMarkdown(
  row: BlockRow,
  words?: WordBudget,
): {
  before?: string;
  after?: string;
} {
  const { before, after } = row;
  const kind = (before ?? after)!.kind;
  // The renderer drops a leading frontmatter, so it always shows as lines.
  if (row.kind === "equal" && kind !== "frontmatter") {
    return { before: before!.text, after: after!.text };
  }
  if (asLines(row.kind, kind)) {
    return {
      ...(before && {
        before: lineBlockHtml(before.text, after?.text, "before", kind),
      }),
      ...(after && {
        after: lineBlockHtml(before?.text, after.text, "after", kind),
      }),
    };
  }
  if (row.kind === "modified") {
    return modifiedSides(before!.text, after!.text, kind, words);
  }
  return {
    ...(before && { before: before.text }),
    ...(after && { after: after.text }),
  };
}
