import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { markdownParser } from "../../markdown/dialect";
import { highlightColourAt } from "../../markdown/dialect/highlight";
import { MARKER_KINDS, spanContent, spansIn, type Span } from "./spans";
import { formattableParts } from "./line-parts";
const formattingParser = markdownParser;
export function clearInlineFormatting(source: string): string {
  const removed: { from: number; to: number }[] = [];
  formattingParser.parse(source).iterate({
    enter(node) {
      if (
        [
          "EmphasisMark",
          "StrikethroughMark",
          "HighlightMark",
          "MathMark",
        ].includes(node.name) ||
        (node.name === "CodeMark" && node.node.parent?.name === "InlineCode")
      ) {
        removed.push({ from: node.from, to: node.to });
      } else if (node.name === "ObsidianComment") {
        removed.push({ from: node.from, to: node.from + 2 });
        // An unclosed block comment ends at the note's end, not at `%%`.
        if (
          node.to - node.from >= 4 &&
          source.slice(node.to - 2, node.to) === "%%"
        ) {
          removed.push({ from: node.to - 2, to: node.to });
        }
      } else if (
        ["Link", "Image", "Autolink", "LinkReference"].includes(node.name)
      ) {
        // Clear Formatting removes link syntax tokens but keeps the label,
        // destination and reference text: `[l](u)` becomes `lu`. A LinkLabel
        // holds `[ref]`, whose brackets are syntax too. Wikilink and embed
        // brackets stay: Obsidian does not class them as formatting.
        for (const mark of node.node.getChildren("LinkMark")) {
          removed.push({ from: mark.from, to: mark.to });
        }
        for (const label of node.node.getChildren("LinkLabel")) {
          removed.push(
            { from: label.from, to: label.from + 1 },
            { from: label.to - 1, to: label.to },
          );
        }
      }
    },
  });
  let result = source;
  for (const range of removed.sort((left, right) => right.from - left.from)) {
    result = result.slice(0, range.from) + result.slice(range.to);
  }
  return result;
}

export function wrapSelection(marker: string): Command {
  return (view) => {
    if (view.state.readOnly) {
      return false;
    }
    const changes = view.state.changeByRange((range) =>
      toggleRange(view.state, range, marker),
    );
    view.dispatch({ ...changes, userEvent: "input" });
    return true;
  };
}

function toggleRange(
  state: EditorState,
  range: SelectionRange,
  marker: string,
) {
  if (range.empty) {
    const unwrapped = unwrapAtCaret(state, range.from, marker);
    if (unwrapped) {
      return unwrapped;
    }
    const word = state.wordAt(range.from);
    if (word) {
      return {
        changes: {
          from: word.from,
          to: word.to,
          insert: marker + state.sliceDoc(word.from, word.to) + marker,
        },
        range: EditorSelection.cursor(range.from + marker.length),
      };
    }
    return toggleSelectedText(state, range, marker);
  }
  // As in Obsidian 1.15, line markers and the selection's edge spaces stay
  // outside the markers.
  const parts = formattableParts(state, range.from, range.to);
  if (parts.length === 0) {
    return { range };
  }
  if (parts.length === 1) {
    return toggleSelectedText(
      state,
      EditorSelection.range(parts[0]!.from, parts[0]!.to),
      marker,
    );
  }
  return toggleLines(state, range, marker);
}

/**
 * A selection over several lines, as in Obsidian: each line's part (its text
 * after the line's markers, `formattableParts`) is wrapped on its own
 * (formatting does not cross a line), or, when every part is already wrapped
 * (markers just outside the selection count), unwrapped. Empty lines are
 * left alone.
 */
function toggleLines(
  state: EditorState,
  range: SelectionRange,
  marker: string,
) {
  const size = marker.length;
  // Widened within the selection's first and last lines only, so the line
  // above or below never joins in.
  const widened = formattableParts(
    state,
    Math.max(state.doc.lineAt(range.from).from, range.from - size),
    Math.min(state.doc.lineAt(range.to).to, range.to + size),
  );
  const parts = formattableParts(state, range.from, range.to);
  const unwrap = [widened, parts].find((candidate) =>
    candidate.every((part) => isWrapped(state, part, marker)),
  );
  const target = unwrap ?? parts;
  const changes = state.changes(
    target.flatMap((part): ChangeSpec[] =>
      unwrap
        ? [
            { from: part.from, to: part.from + size },
            { from: part.to - size, to: part.to },
          ]
        : mergedWrap(part, spansOnItsLine(state, part, marker), marker),
    ),
  );
  const start = changes.mapPos(target[0]!.from, 1);
  const stop = changes.mapPos(target.at(-1)!.to, -1);
  return {
    changes,
    range:
      range.head < range.anchor
        ? EditorSelection.range(stop, start)
        : EditorSelection.range(start, stop),
  };
}

function isWrapped(
  state: EditorState,
  part: { from: number; to: number },
  marker: string,
): boolean {
  const text = state.sliceDoc(part.from, part.to);
  return (
    text.length >= marker.length * 2 &&
    text.startsWith(marker) &&
    text.endsWith(marker) &&
    holdsOwnMarkers(text, marker) &&
    canUnwrap(state, part, marker) &&
    !holdsSeveralSpans(state, part, part, marker)
  );
}

/**
 * Whether `text` itself holds the italics to strip: in `*‹**a** and **b**›*`
 * the italics are outside, and the `**` at the selection's ends are bold.
 */
function holdsOwnMarkers(text: string, marker: string): boolean {
  return (
    marker !== "*" ||
    (/^\**/u.exec(text)![0].length % 2 === 1 &&
      /\**$/u.exec(text)![0].length % 2 === 1)
  );
}

/**
 * Whether markers at the ends of `wrapped` belong to different spans, as in
 * `**a** and **b**`: the spans in `selected` exist and none reaches both ends.
 */
function holdsSeveralSpans(
  state: EditorState,
  selected: { from: number; to: number },
  wrapped: { from: number; to: number },
  marker: string,
): boolean {
  const spans = markerSpans(state, marker, selected.from, selected.to);
  // A span may start a marker's length in, as the bold inside `***a***` does.
  return (
    spans.length > 0 &&
    !spans.some(
      (span) =>
        span.from - wrapped.from <= marker.length &&
        wrapped.to - span.to <= marker.length,
    )
  );
}

/**
 * Whether the markers at both ends of `from`–`to` are whole ones: a `*` in
 * an even run of asterisks is half of a bold pair, not italics.
 */
function canUnwrap(
  state: EditorState,
  { from, to }: { from: number; to: number },
  marker: string,
): boolean {
  if (marker !== "*") {
    return true;
  }
  const before = state.sliceDoc(state.doc.lineAt(from).from, from);
  const inside = state.sliceDoc(from, to);
  const after = state.sliceDoc(to, state.doc.lineAt(to).to);
  const trailing = (text: string) => /\**$/u.exec(text)![0].length;
  const leading = (text: string) => /^\**/u.exec(text)![0].length;
  return (
    (trailing(before) + leading(inside)) % 2 === 1 &&
    (trailing(inside) + leading(after)) % 2 === 1
  );
}

/** The spans of `marker` overlapping `from`–`to` that open with it (not `_`). */
function markerSpans(
  state: EditorState,
  marker: string,
  from: number,
  to: number,
): Span[] {
  return spansIn(state, MARKER_KINDS[marker]!, from, to).filter(
    (span) => state.sliceDoc(span.from, span.from + marker.length) === marker,
  );
}

/** The spans `part` overlaps, leaving out any that runs over a line break. */
function spansOnItsLine(
  state: EditorState,
  part: { from: number; to: number },
  marker: string,
): Span[] {
  const line = state.doc.lineAt(part.from);
  return markerSpans(state, marker, part.from, part.to).filter(
    (span) => span.from >= line.from && span.to <= line.to,
  );
}

/** The edit that removes `span`'s markers, `range` kept on the same text. */
function unwrapSpan(state: EditorState, span: Span, range: SelectionRange) {
  return keepingRange(state, range, [
    { from: span.from, to: span.from + span.open },
    { from: span.to - span.close, to: span.to },
  ]);
}

/** `changes`, with `range` moved to stay on the same text. */
function keepingRange(
  state: EditorState,
  range: SelectionRange,
  changes: ChangeSpec[],
) {
  const set = state.changes(changes);
  const forward = range.head >= range.anchor;
  return {
    changes: set,
    range: EditorSelection.range(
      set.mapPos(range.anchor, forward ? 1 : -1),
      set.mapPos(range.head, forward ? -1 : 1),
    ),
  };
}

function unwrapAtCaret(state: EditorState, position: number, marker: string) {
  const span = markerSpans(state, marker, position, position).find(
    (candidate) =>
      position >= spanContent(candidate).from &&
      position <= spanContent(candidate).to,
  );
  return span
    ? unwrapSpan(state, span, EditorSelection.cursor(position))
    : undefined;
}

/**
 * A selection on one line, as Obsidian 1.14 toggles it: inside a span of the
 * marker, the span is unwrapped; overlapping spans are merged into one around
 * the selection and them.
 */
function toggleOverSpans(
  state: EditorState,
  range: SelectionRange,
  marker: string,
) {
  const spans = markerSpans(state, marker, range.from, range.to);
  const inside = spans.find(
    (span) =>
      range.from >= spanContent(span).from && range.to <= spanContent(span).to,
  );
  if (inside) {
    return unwrapSpan(state, inside, range);
  }
  if (!spans.length) {
    return undefined;
  }
  return keepingRange(state, range, mergedWrap(range, spans, marker));
}

/** The edit that wraps `range` and the `spans` it overlaps in one pair. */
function mergedWrap(
  range: { from: number; to: number },
  spans: Span[],
  marker: string,
): ChangeSpec[] {
  return [
    {
      from: Math.min(range.from, spans[0]?.from ?? range.from),
      insert: marker,
    },
    ...spans.flatMap((span) => [
      { from: span.from, to: span.from + span.open },
      { from: span.to - span.close, to: span.to },
    ]),
    { from: Math.max(range.to, spans.at(-1)?.to ?? range.to), insert: marker },
  ];
}

function toggleSelectedText(
  state: EditorState,
  range: SelectionRange,
  marker: string,
) {
  const selected = state.sliceDoc(range.from, range.to);
  if (isWrapped(state, range, marker)) {
    // A coloured highlight's emoji goes with its markers.
    const open =
      marker === "==" && highlightColourAt(selected, 2) ? 4 : marker.length;
    const insert = selected.slice(open, -marker.length);
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(range.from, range.from + insert.length),
    };
  }
  if (
    state.sliceDoc(Math.max(0, range.from - marker.length), range.from) ===
      marker &&
    state.sliceDoc(range.to, range.to + marker.length) === marker &&
    canUnwrap(state, range, marker) &&
    !holdsSeveralSpans(
      state,
      range,
      { from: range.from - marker.length, to: range.to + marker.length },
      marker,
    )
  ) {
    return {
      changes: [
        { from: range.from - marker.length, to: range.from },
        { from: range.to, to: range.to + marker.length },
      ],
      range: EditorSelection.range(
        range.from - marker.length,
        range.to - marker.length,
      ),
    };
  }
  const overSpans = toggleOverSpans(state, range, marker);
  if (overSpans) {
    return overSpans;
  }
  return {
    changes: {
      from: range.from,
      to: range.to,
      insert: marker + selected + marker,
    },
    range: EditorSelection.range(
      range.from + marker.length,
      range.to + marker.length,
    ),
  };
}
