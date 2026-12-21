import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { BlockType, RectangleMarker, layer } from "@codemirror/view";
import type { BlockInfo, EditorView, ViewUpdate } from "@codemirror/view";
import { caretCharacterPosition } from "./caret";
import { caretFillsLine, caretModeOf } from "./caret-view";
import { tintedSpans, type Span } from "./cursor-cell";
import { paintsBox, widgetElement } from "./block-geometry";
import {
  ATOMIC_TAGS,
  domRange,
  flowRects,
  lineContentBox,
  outOfFlow,
  rowOf,
  visualRows,
  type Row,
} from "./selection-rows";
import {
  closeSeams,
  joinTouchingRuns,
  listIndentEnd,
  type LineBox,
} from "./selection-shape";

/**
 * Where a list line's tint starts. The text alone cannot tell a list item from
 * a `- x` line in a code block, whose indentation is real text and keeps its
 * tint, so the marker must be a parsed list marker.
 */
function listIndentOf(view: EditorView, block: BlockInfo): number {
  const indent = listIndentEnd(
    view.state.doc.sliceString(block.from, block.to),
  );
  if (indent === 0) {
    return 0;
  }
  const node = syntaxTree(view.state).resolveInner(block.from + indent, 1);
  return node.name === "ListMark" ? indent : 0;
}

/**
 * The selection drawn as Obsidian's native selection looks: square-cornered
 * rectangles, each row as tall as its line-height box (a heading's padding
 * stays untinted, consecutive lines meet), as wide as its text, then a short
 * stub (about a space) stands for the line break it includes; an empty line
 * gets a thin stub. There is no full-width band, and a code block's
 * background shows untinted around its code. Rendered block widgets inside
 * the selection are tinted whole.
 *
 * CodeMirror's own selection layer (drawSelection) stays for its hidden
 * native-selection handling, and is hidden in base.css. Its hide-native
 * pieces are not exported separately, so its marker pass (measure phase,
 * not profiled) still runs; this layer reads the shared geometry once per
 * update.
 */
const CLASS = "cm-selectionBackground";
/** An empty line's stub, as measured in Obsidian 1.14.4. */
const EMPTY_STUB = 4;

function base(view: EditorView): { left: number; top: number } {
  const rect = view.scrollDOM.getBoundingClientRect();
  return {
    left: rect.left - view.scrollDOM.scrollLeft,
    top: rect.top - view.scrollDOM.scrollTop,
  };
}

function breakStub(view: EditorView): number {
  return Math.max(EMPTY_STUB, Math.round(view.defaultCharacterWidth * 0.5));
}

interface Geometry {
  origin: { left: number; top: number };
  content: DOMRect;
  lines: LineBox[];
}

/**
 * The text from `from` to `to` (inside one text block), one rectangle per
 * contiguous run on each visual row, as tall as that row's line-height box. A wrapped line is
 * tinted only on its text, row by row; runs that the browser lays out apart
 * (bidirectional text) stay apart.
 */
function textMarkers(
  view: EditorView,
  rows: Row[],
  span: { from: number; to: number },
  { origin }: Geometry,
): RectangleMarker[] {
  const range = domRange(view, span.from, span.to);
  if (!range) {
    return [];
  }
  const runsByRow = new Map<Row, { left: number; right: number }[]>();
  for (const rect of flowRects(range)) {
    if (rect.width <= 0) {
      continue;
    }
    const row = rowOf(rows, rect);
    const list = runsByRow.get(row) ?? [];
    list.push({ left: rect.left, right: rect.right });
    runsByRow.set(row, list);
  }
  const out: RectangleMarker[] = [];
  for (const [row, list] of runsByRow) {
    list.sort((a, b) => a.left - b.left);
    const runs: { left: number; right: number }[] = [];
    for (const rect of list) {
      const last = runs[runs.length - 1];
      // Touching runs merge; so do runs separated only by empty space
      // (a checkbox's or code span's margin). Runs with other content of
      // the line between them (bidirectional text) stay apart.
      if (
        last &&
        (rect.left <= last.right + 1 ||
          !row.content.some(
            (box) => box.right > last.right + 0.5 && box.left < rect.left - 0.5,
          ))
      ) {
        last.right = Math.max(last.right, rect.right);
      } else {
        runs.push({ ...rect });
      }
    }
    for (const run of runs) {
      out.push(
        new RectangleMarker(
          CLASS,
          run.left - origin.left,
          row.top - origin.top,
          run.right - run.left,
          row.bottom - row.top,
        ),
      );
    }
  }
  return out;
}

/**
 * Where a rendered block shows something: the box of the first element on
 * the way down that paints one (a callout, a table's cells), or the text and
 * atomic content (a formula, an image) of elements that don't. Empty layout
 * space around them (a narrow table's row, a centred formula's margins) is
 * not part of it.
 */
function visibleBoxes(
  element: Element,
  cache: Map<Element, boolean>,
): DOMRect[] {
  if (outOfFlow(element, cache)) {
    return [];
  }
  const style = getComputedStyle(element);
  // Controls that show on hover (a table's add-row button) take no room.
  if (style.visibility === "hidden" || style.opacity === "0") {
    return [];
  }
  // The block itself is a widget (contenteditable=false), so only replaced
  // content and formulas count as one box here.
  const replaced =
    ATOMIC_TAGS.has(element.localName) ||
    element.classList.contains("MathJax") ||
    element.classList.contains("katex");
  if (replaced || paintsBox(style)) {
    return [...element.getClientRects()];
  }
  const boxes: DOMRect[] = [];
  const range = element.ownerDocument.createRange();
  for (let child = element.firstChild; child; child = child.nextSibling) {
    if (child instanceof Element) {
      boxes.push(...visibleBoxes(child, cache));
    } else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
      range.selectNodeContents(child);
      boxes.push(...range.getClientRects());
    }
  }
  return boxes.filter((box) => box.width > 0 && box.height > 0);
}

/** A rendered block in the selection, tinted where it shows something. */
function widgetMarker(
  view: EditorView,
  block: BlockInfo,
  { origin, content }: Geometry,
): RectangleMarker {
  const element = widgetElement(view, block);
  const boxes = element ? visibleBoxes(element, new Map()) : [];
  const top = block.top + view.documentTop;
  if (boxes.length === 0) {
    return new RectangleMarker(
      CLASS,
      content.left - origin.left,
      top - origin.top,
      content.width,
      block.height,
    );
  }
  const left = Math.min(...boxes.map((box) => box.left));
  const right = Math.max(...boxes.map((box) => box.right));
  const upper = Math.min(...boxes.map((box) => box.top));
  const lower = Math.max(...boxes.map((box) => box.bottom));
  return new RectangleMarker(
    CLASS,
    left - origin.left,
    upper - origin.top,
    right - left,
    lower - upper,
  );
}

/**
 * The widget's block in the same coordinates as text line boxes, with
 * `edge` at the visible top of its painted content (a table's cells, a
 * formula), which can sit below the block's top.
 */
function widgetSeamLine(
  view: EditorView,
  block: BlockInfo,
  geometry: Geometry,
): LineBox {
  const { origin } = geometry;
  const scaleY = view.scaleY || 1;
  const fallbackTop = block.top * scaleY + view.documentTop;
  const element = widgetElement(view, block);
  const rect = element?.getBoundingClientRect();
  const top = (rect ? rect.top : fallbackTop) - origin.top;
  const bottom =
    (rect ? rect.bottom : fallbackTop + block.height * scaleY) - origin.top;
  const painted = element ? visibleBoxes(element, new Map()) : [];
  const edge =
    (painted.length
      ? Math.min(...painted.map((box) => box.top))
      : (rect?.top ?? fallbackTop)) - origin.top;
  return { top, bottom, widget: true, edge };
}

function blockMarkers(
  view: EditorView,
  range: Span,
  block: BlockInfo,
  geometry: Geometry,
): RectangleMarker[] {
  if (block.type !== BlockType.Text) {
    // A rendered block (table, HTML, math, embed). Even when it is not
    // fully selected, typographic leading of the text above still closes
    // against its visible edge while the widget stays on screen.
    geometry.lines.push(widgetSeamLine(view, block, geometry));
    if (range.from > block.from || range.to < block.to) {
      return [];
    }
    return [widgetMarker(view, block, geometry)];
  }
  const { origin, lines } = geometry;
  const box = lineContentBox(view, block);
  // CodeMirror's block.length includes the line break, so an empty
  // line has length 1. The document line's length does not.
  const empty = view.state.doc.lineAt(block.from).length === 0;
  lines.push({
    top: box.top - origin.top,
    bottom: box.bottom - origin.top,
    ...(empty ? { empty: true } : {}),
  });
  const markers: RectangleMarker[] = [];
  const rows = visualRows(view, block);
  const indent = listIndentOf(view, block);
  const from = Math.max(range.from, block.from + indent);
  const to = Math.min(range.to, block.to);
  if (to > from) {
    markers.push(...textMarkers(view, rows, { from, to }, geometry));
  }
  if (range.to > block.to && range.from <= block.to) {
    const end = view.coordsAtPos(block.to, -1) ?? view.coordsAtPos(block.to, 1);
    if (end) {
      const row = rowOf(rows, end);
      markers.push(
        new RectangleMarker(
          CLASS,
          end.left - origin.left,
          row.top - origin.top,
          block.length === 0 ? EMPTY_STUB : breakStub(view),
          row.bottom - row.top,
        ),
      );
    }
  }
  return markers;
}

export function selectionMarkers(view: EditorView): RectangleMarker[] {
  // A caret-only selection has no rectangles. Skip the content-box read so
  // scrolling does not force layout on every viewport update.
  if (view.state.selection.ranges.every((range) => range.empty)) {
    return [];
  }
  const geometry: Geometry = {
    origin: base(view),
    content: view.contentDOM.getBoundingClientRect(),
    lines: [],
  };
  const visual = blockTakesCharacter(view);
  const out: RectangleMarker[] = [];
  for (const selected of view.state.selection.ranges) {
    const cursorCell = visual && blockCoversCharacter(view, selected);
    for (const range of tintedSpans(view.state.doc, selected, cursorCell)) {
      out.push(...spanMarkers(view, range, geometry));
    }
  }
  if (out.length === 0) {
    return out;
  }
  return joinedMarkers(out, geometry.lines);
}

/**
 * Whether Vim's visual block cursor takes the character it is on out of the
 * tint. Only a caret that fills its line (VS Code's, `vscodevim`) does:
 * Obsidian's block is shorter than the row and the tint runs on under it, its
 * edge flush with the block's.
 */
function blockTakesCharacter(view: EditorView): boolean {
  return caretModeOf(view) === "visual" && caretFillsLine(view);
}

/**
 * Whether Vim's visual block cursor is drawn over the character at the
 * selection's head, so the tint leaves that character to it. A character
 * Live Preview replaces with a widget (a list item's `-`, which its bullet
 * stands for; inline math; a table) has no text box: the block is drawn
 * empty beside the widget, not over it. The tint keeps such a character, or
 * its widget would be the one part of the selection left untinted.
 */
function blockCoversCharacter(
  view: EditorView,
  range: { anchor: number; head: number },
): boolean {
  const { doc } = view.state;
  const at = caretCharacterPosition(doc, range, "visual");
  if (at >= doc.length || doc.sliceString(at, at + 1) === "\n") {
    return true;
  }
  return view.coordsForChar(at) !== null;
}

/**
 * The markers with a line's text and its break stub joined into one
 * rectangle, and the rows next to a rendered widget closed against it
 * (selection-shape.ts).
 */
function joinedMarkers(
  markers: RectangleMarker[],
  lines: LineBox[],
): RectangleMarker[] {
  const boxes = markers.map((marker) => ({
    left: marker.left,
    top: marker.top,
    width: marker.width ?? 0,
    height: marker.height,
  }));
  return joinTouchingRuns(closeSeams(boxes, lines)).map(
    (box) =>
      new RectangleMarker(CLASS, box.left, box.top, box.width, box.height),
  );
}

function spanMarkers(
  view: EditorView,
  range: Span,
  geometry: Geometry,
): RectangleMarker[] {
  const out: RectangleMarker[] = [];
  for (const block of view.viewportLineBlocks) {
    if (block.to < range.from || block.from > range.to) {
      continue;
    }
    const parts = Array.isArray(block.type) ? block.type : [block];
    for (const part of parts) {
      if (part.to < range.from || part.from > range.to) {
        continue;
      }
      out.push(...blockMarkers(view, range, part, geometry));
    }
  }
  return out;
}

/** What each editor's selection was last judged to draw about the cursor block. */
const blockTookCharacter = new WeakMap<EditorView, boolean>();

/**
 * Whether the selection is drawn again. The caret's profile is a setting its
 * source reads on demand (`vscodian.markdown.vim.caretStyle`) and the mode a
 * state it reports, so a change of either, which decides whether the tint
 * leaves the cursor's character, arrives as an update with nothing else in it.
 */
export function selectionNeedsRedraw(update: ViewUpdate): boolean {
  const takes = blockTakesCharacter(update.view);
  const blockChanged = (blockTookCharacter.get(update.view) ?? false) !== takes;
  blockTookCharacter.set(update.view, takes);
  return (
    blockChanged ||
    update.docChanged ||
    update.selectionSet ||
    update.viewportChanged ||
    update.geometryChanged
  );
}

export const selectionLayer: Extension = layer({
  above: false,
  class: "mw-selection-layer",
  markers: selectionMarkers,
  update: selectionNeedsRedraw,
});
