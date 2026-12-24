import { EditorSelection } from "@codemirror/state";
import type { EditorState, SelectionRange } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { documentTree } from "./document-tree";
import { htmlElementAt } from "./html-elements";

/** Spans whose marks Live Preview hides from both ends of their text. */
const SPANS = new Set([
  "StrongEmphasis",
  "Emphasis",
  "Strikethrough",
  "Highlight",
  "InlineCode",
  "Link",
  "Autolink",
  "WikiLink",
  "Escape",
  "HTMLTag",
]);

interface Span {
  from: number;
  to: number;
  /** Where its visible text starts and ends, inside the hidden marks. */
  textFrom: number;
  textTo: number;
}

/** The spans of the line holding `at`, innermost first. */
function spansAt(
  state: EditorState,
  hidden: DecorationSet,
  at: number,
): Span[] {
  const line = state.doc.lineAt(at);
  const found: Span[] = [];
  state.field(documentTree).iterate({
    from: line.from,
    to: line.to,
    enter: (node: SyntaxNodeRef) => {
      if (!SPANS.has(node.name)) {
        return;
      }
      const to = htmlElementAt(state, node)?.to ?? node.to;
      const textFrom = skipHidden(hidden, node.from, to);
      const textTo = skipHiddenBack(hidden, to, textFrom);
      // A closing tag is all mark: the pair's span covers it.
      if (textFrom < textTo) {
        found.push({ from: node.from, to, textFrom, textTo });
      }
    },
  });
  return found.sort((a, b) => a.to - a.from - (b.to - b.from));
}

/** A mark drawn as nothing: replaced, with no widget in its place. */
function hiddenAt(
  hidden: DecorationSet,
  from: number,
): { from: number; to: number } | undefined {
  let found: { from: number; to: number } | undefined;
  hidden.between(from, from + 1, (start, end, value) => {
    if (value.point && !value.spec.widget && start <= from && end > from) {
      found = { from: start, to: end };
      return false;
    }
    return undefined;
  });
  return found;
}

function skipHidden(
  hidden: DecorationSet,
  from: number,
  limit: number,
): number {
  let at = from;
  for (let mark = hiddenAt(hidden, at); mark && at < limit;) {
    at = mark.to;
    mark = hiddenAt(hidden, at);
  }
  return at;
}

function skipHiddenBack(
  hidden: DecorationSet,
  from: number,
  limit: number,
): number {
  let at = from;
  for (let mark = hiddenAt(hidden, at - 1); mark && at > limit;) {
    at = mark.from;
    mark = hiddenAt(hidden, at - 1);
  }
  return at;
}

/**
 * Where a click at `at` puts the caret: at the edge of hidden marks, outside
 * them, as in Obsidian.
 */
export function outsideMarks(
  state: EditorState,
  hidden: DecorationSet,
  at: number,
): number {
  let position = at;
  for (const span of spansAt(state, hidden, at)) {
    // Between its marks and its text, nested marks included.
    if (position > span.from && position <= span.textFrom) {
      position = span.from;
    } else if (position < span.to && position >= span.textTo) {
      position = span.to;
    }
  }
  return position;
}

/**
 * The selection a drag over the rendered text leaves, as in Obsidian. Within a
 * line, each span is taken by how much of its visible text the selection
 * holds: all of it, and its hidden marks come too; part of it, and an end among
 * the marks goes to the edge of the text; none of it, and that end leaves the
 * span. Over several lines, an end at hidden marks moves outside them.
 */
export function takeHiddenMarks(
  state: EditorState,
  hidden: DecorationSet,
  range: SelectionRange,
): SelectionRange {
  if (range.empty) {
    return range;
  }
  let { from, to } = range;
  if (to > state.doc.lineAt(from).to) {
    from = outsideMarks(state, hidden, from);
    to = outsideMarks(state, hidden, to);
  } else {
    for (const span of spansAt(state, hidden, from)) {
      ({ from, to } = takeSpan(span, from, to));
    }
  }
  return range.anchor <= range.head
    ? EditorSelection.range(from, to)
    : EditorSelection.range(to, from);
}

function takeSpan(
  span: Span,
  from: number,
  to: number,
): { from: number; to: number } {
  if (from <= span.textFrom && to >= span.textTo) {
    return { from: Math.min(from, span.from), to: Math.max(to, span.to) };
  }
  const holdsText = from < span.textTo && to > span.textFrom;
  if (from >= span.from && from < span.textFrom) {
    from = holdsText ? span.textFrom : span.from;
  } else if (from >= span.textTo && from < span.to) {
    from = span.to;
  }
  if (to > span.textTo && to <= span.to) {
    to = holdsText ? span.textTo : span.to;
  } else if (to > span.from && to <= span.textFrom) {
    to = span.from;
  }
  return { from, to };
}
