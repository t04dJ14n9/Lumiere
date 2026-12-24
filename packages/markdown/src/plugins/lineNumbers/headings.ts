import { foldedRanges } from "@codemirror/language";
import {
  RangeSet,
  StateField,
  type EditorState,
  type Range,
  type Transaction,
} from "@codemirror/state";
import { GutterMarker, gutterLineClass } from "@codemirror/view";
import {
  changedBlocks,
  isPlainTextEdit,
  markdownTree,
} from "../livePreview/api";
import type { SyntaxNode } from "@lezer/common";
import { taskHeading } from "../../markdown/tasks";

/**
 * Marks the gutter cells of heading, code and list item lines, so line
 * numbers align with their larger or smaller text and their padding.
 */
class HeadingLine extends GutterMarker {
  override elementClass: string;
  constructor(
    readonly level: number,
    readonly position: "" | " is-first-line" | " is-unpadded",
  ) {
    super();
    // Some headings have no padding above (markdown.css); nor have their numbers.
    this.elementClass = `md-h${level}-gutter${position}`;
  }
  override eq(other: GutterMarker): boolean {
    return (
      other instanceof HeadingLine &&
      other.level === this.level &&
      other.position === this.position
    );
  }
}
const levels = [1, 2, 3, 4, 5, 6];
const markers = levels.map((level) => new HeadingLine(level, ""));
const firstLineMarkers = levels.map(
  (level) => new HeadingLine(level, " is-first-line"),
);
const unpaddedMarkers = levels.map(
  (level) => new HeadingLine(level, " is-unpadded"),
);

/** Whether a fold hides the line starting at `from`. */
function isFoldedAway(state: EditorState, from: number): boolean {
  let folded = false;
  foldedRanges(state).between(from, from, (start) => {
    folded ||= start < from;
  });
  return folded;
}

/**
 * Whether line `number` is one empty line after a plain ATX heading, with that
 * line on screen: the CSS (markdown.css) only sees the lines drawn.
 */
function followsHeading(state: EditorState, number: number): boolean {
  if (number < 3) {
    return false;
  }
  const empty = state.doc.line(number - 1);
  if (empty.length > 0 || isFoldedAway(state, empty.from)) {
    return false;
  }
  const above = state.doc.line(number - 2);
  const block = markdownTree(state).topNode.childAfter(above.from);
  return (
    !!block && block.from <= above.to && block.name.startsWith("ATXHeading")
  );
}

function isQuoted(node: SyntaxNode): boolean {
  for (let at = node.parent; at; at = at.parent) {
    if (at.name === "Blockquote") {
      return true;
    }
  }
  return false;
}

function headingMarker(
  state: EditorState,
  heading: SyntaxNode,
  level: number,
): HeadingLine {
  const { number } = state.doc.lineAt(heading.from);
  if (number === 1) {
    return firstLineMarkers[level - 1]!;
  }
  const unpadded = isQuoted(heading) || followsHeading(state, number);
  return (unpadded ? unpaddedMarkers : markers)[level - 1]!;
}

class CodeLine extends GutterMarker {
  override elementClass = "md-code-gutter";
  override eq(other: GutterMarker): boolean {
    return other instanceof CodeLine;
  }
}
const codeLine = new CodeLine();

class ListLine extends GutterMarker {
  override elementClass = "md-list-gutter";
  override eq(other: GutterMarker): boolean {
    return other instanceof ListLine;
  }
}
const listLine = new ListLine();
// Headings are blocks; these are the only nodes that can contain one.
const containers = new Set([
  "Document",
  "Blockquote",
  "BulletList",
  "OrderedList",
  "ListItem",
]);

/** The marked lines of the note, or of the lines starting in `range`. */
export function headingLines(
  state: EditorState,
  range?: { from: number; to: number },
): RangeSet<GutterMarker> {
  return RangeSet.of(markedLines(state, range), true);
}

function markedLines(
  state: EditorState,
  range?: { from: number; to: number },
): Range<GutterMarker>[] {
  const ranges: Range<GutterMarker>[] = [];
  markdownTree(state).iterate({
    ...range,
    enter(node) {
      const level = /^(?:ATXHeading|SetextHeading)(\d)$/.exec(node.name)?.[1];
      if (level) {
        const line = state.doc.lineAt(node.from);
        const marker = headingMarker(state, node.node, Number(level));
        ranges.push(marker.range(line.from));
        return false;
      }
      if (node.name === "Task") {
        const line = state.doc.lineAt(node.from);
        const heading = taskHeading(state.sliceDoc(node.from, line.to));
        if (heading) {
          const marker = headingMarker(state, node.node, heading.level);
          ranges.push(marker.range(line.from));
        }
        return false;
      }
      if (node.name === "ListItem") {
        // As Live Preview pads them: an item's first line, outside quotes.
        const line = state.doc.lineAt(node.from);
        if (!/\S/u.test(state.sliceDoc(line.from, node.from))) {
          ranges.push(listLine.range(line.from));
        }
      }
      if (node.name === "FencedCode") {
        const last = state.doc.lineAt(node.to).number;
        for (let n = state.doc.lineAt(node.from).number; n <= last; n++) {
          ranges.push(codeLine.range(state.doc.line(n).from));
        }
        return false;
      }
      return containers.has(node.name);
    },
  });
  // The walk also enters blocks that only touch the range.
  return range
    ? ranges.filter(
        (marker) => marker.from >= range.from && marker.from <= range.to,
      )
    : ranges;
}

/**
 * After an edit that may have made or unmade marked lines (Enter, a `#`, a
 * fence), only the lines of the top-level blocks Live Preview found changed
 * are marked again; the others keep their markers, moved.
 */
function remarkChangedBlocks(
  value: RangeSet<GutterMarker>,
  transaction: Transaction,
): RangeSet<GutterMarker> {
  const region = changedBlocks(transaction);
  if (!region) {
    return headingLines(transaction.state);
  }
  // A heading two lines on is padded according to the lines above it.
  const { doc } = transaction.state;
  const last = Math.min(doc.lineAt(region.to).number + 2, doc.lines);
  const marked = { from: region.from, to: doc.line(last).to };
  return value.map(transaction.changes).update({
    filterFrom: marked.from,
    filterTo: marked.to,
    filter: (from) => from < marked.from || from > marked.to,
    add: markedLines(transaction.state, marked),
    sort: true,
  });
}

export const headingGutterClasses = StateField.define<RangeSet<GutterMarker>>({
  create: headingLines,
  update(value, transaction) {
    // Folding and unfolding hide and show the empty line above a heading. A
    // caret moved into a fold opens it without an effect, so compare the folds.
    if (
      !transaction.docChanged &&
      foldedRanges(transaction.state) !== foldedRanges(transaction.startState)
    ) {
      return headingLines(transaction.state);
    }
    if (isPlainTextEdit(transaction)) {
      // No line became or stopped being a heading, list item or code line.
      return value.map(transaction.changes);
    }
    if (
      markdownTree(transaction.state) === markdownTree(transaction.startState)
    ) {
      return value;
    }
    return transaction.docChanged
      ? remarkChangedBlocks(value, transaction)
      : headingLines(transaction.state);
  },
  provide: (field) => gutterLineClass.from(field),
});
