import type { ChangeSpec, EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { opensWithCalloutMarker } from "../../markdown/callout-marker";
import { parseMarkdown } from "../../markdown/dialect";

/** A callout's quote and the type written in its first line. */
export interface Callout {
  from: number;
  to: number;
  typeFrom: number;
  typeTo: number;
  /** As written between `[!` and the first `|` or `]`. */
  type: string;
  /** Its first line, from its own `>`. */
  header: string;
}

const HEADER = /^>[ \t]*\[!([^\]|\n]*)/u;

/** The quotes meeting `from`..`to` that are callouts, outer before inner. */
function calloutQuotes(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number }[] {
  const quotes: { from: number; to: number }[] = [];
  parseMarkdown(state.doc).iterate({
    from,
    to,
    enter(node) {
      if (
        node.name === "Blockquote" &&
        opensWithCalloutMarker(state.sliceDoc(node.from, node.to))
      ) {
        quotes.push({ from: node.from, to: node.to });
      }
    },
  });
  return quotes;
}

function headerOf(state: EditorState, from: number): string {
  return state.sliceDoc(from, state.doc.lineAt(from).to);
}

function readCallout(
  state: EditorState,
  quote: { from: number; to: number },
): Callout | undefined {
  const header = headerOf(state, quote.from);
  const marker = HEADER.exec(header);
  if (!marker) {
    return undefined;
  }
  const typeTo = quote.from + marker[0].length;
  const type = marker[1]!;
  return { ...quote, typeFrom: typeTo - type.length, typeTo, type, header };
}

/**
 * The callout on the line of `position`: the outermost, which is the block
 * drawn, or the innermost, which is the one a caret there is in.
 */
export function calloutAt(
  state: EditorState,
  position: number,
  which: "outer" | "inner",
): Callout | undefined {
  const line = state.doc.lineAt(position);
  const quotes = calloutQuotes(state, line.from, line.to);
  const quote = which === "outer" ? quotes[0] : quotes.at(-1);
  return quote && readCallout(state, quote);
}

/**
 * Which callout was chosen, in terms that hold after the note is rewritten
 * under the open list. A position does not: a reload writes the smallest
 * change, which can start inside the `> [!` two callouts share.
 */
export interface CalloutMark {
  header: string;
  /** Its place among the callouts whose first line is that, and their count. */
  index: number;
  count: number;
}

/** The callouts of the note whose first line is `header`, in order. */
function calloutsHeaded(state: EditorState, header: string) {
  return calloutQuotes(state, 0, state.doc.length).filter(
    (quote) => headerOf(state, quote.from) === header,
  );
}

export function markCallout(
  state: EditorState,
  { from, header }: Callout,
): CalloutMark {
  const alike = calloutsHeaded(state, header);
  const index = alike.findIndex((quote) => quote.from === from);
  return { header, index, count: alike.length };
}

/** The marked callout, unless it is gone or can no longer be told apart. */
export function markedCallout(
  state: EditorState,
  { header, index, count }: CalloutMark,
): Callout | undefined {
  const alike = calloutsHeaded(state, header);
  const quote = alike.length === count ? alike[index] : undefined;
  return quote && readCallout(state, quote);
}

/** Write `type` in place of the callout's: metadata, fold and title stay. */
export function typeChange(callout: Callout, type: string): ChangeSpec {
  return { from: callout.typeFrom, to: callout.typeTo, insert: type };
}

/**
 * The callout's own `>` on each later line that has one, with the one space or
 * tab after it, by line number. The parser marks every `>` that quotes (none
 * that is code, none on a lazy line), so a line's own is the one as deep as
 * the callout is.
 */
function ownMarks(
  state: EditorState,
  callout: Callout,
): Map<number, { from: number; to: number }> {
  const tree = parseMarkdown(state.doc);
  let depth = 0;
  for (
    let node: SyntaxNode | null = tree.resolveInner(callout.from, 1);
    node;
    node = node.parent
  ) {
    depth += node.name === "Blockquote" ? 1 : 0;
  }
  const header = state.doc.lineAt(callout.from).number;
  const seen = new Map<number, number>();
  const own = new Map<number, { from: number; to: number }>();
  tree.iterate({
    from: callout.from,
    to: callout.to,
    enter({ name, from, to }) {
      if (name !== "QuoteMark") {
        return;
      }
      const line = state.doc.lineAt(from).number;
      const count = (seen.get(line) ?? 0) + 1;
      seen.set(line, count);
      if (line > header && count === depth) {
        const isSpaced = /[ \t]/u.test(state.sliceDoc(to, to + 1));
        own.set(line, { from, to: isSpaced ? to + 1 : to });
      }
    },
  });
  return own;
}

/**
 * Obsidian's None: the first line goes, its title and fold sign with it, and
 * every other line loses one level of quote.
 */
export function removalOfCallout(
  state: EditorState,
  callout: Callout,
): ChangeSpec[] {
  const { doc } = state;
  const header = doc.lineAt(callout.from);
  const marks = ownMarks(state, callout);
  let first =
    header.number < doc.lines
      ? { from: header.from, to: header.to + 1 }
      : { from: Math.max(0, header.from - 1), to: header.to };
  // A list marker before the callout stays, and takes the first body line.
  if (!/^[ \t>]*$/u.test(doc.sliceString(header.from, callout.from))) {
    const body = marks.get(header.number + 1);
    marks.delete(header.number + 1);
    first = { from: callout.from, to: body?.to ?? header.to };
  }
  return [first, ...marks.values()];
}
