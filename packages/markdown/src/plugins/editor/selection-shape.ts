/**
 * The shape of the drawn selection, as pure geometry: which rectangles join
 * into one, which of their corners round, and where a list line's tint
 * starts. selection-layer.ts measures the rectangles; this decides how they
 * look, so it is testable without a DOM.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The corner radius in selection.css, which also bounds a "covered" corner. */
export const SELECTION_RADIUS = 4;

/** Measured edges of adjacent rows and runs differ by subpixel rounding. */
const TOUCH = 1;

/**
 * A widget's block and the text line above it can sit a few pixels apart
 * (subpixel rounding, a wrapper's margin). This is still one seam. A
 * heading's padding (16px or more) is larger and stays open.
 */
const WIDGET_TOUCH = 8;

/** Wider than a line-break or empty-line stub (about 4–8px). */
const STUB = 12;

/** A selected line's content box (padding already removed), same coordinates as the boxes. */
export interface LineBox {
  top: number;
  bottom: number;
  /** A still-rendered block widget (a table, display math, HTML, ...). */
  widget?: boolean;
  /** A selected empty line, such as the one between a sentence and a widget. */
  empty?: boolean;
  /** Visible top of a widget's painted content, when it is below the block edge. */
  edge?: number;
}

/** Whether two boxes overlap horizontally by more than a hairline. */
function overlapsX(a: Box, b: Box): boolean {
  return a.left < b.left + b.width - 0.5 && b.left < a.left + a.width - 0.5;
}

/** Whether a box sits in a line's vertical span. */
function inLine(box: Box, line: LineBox): boolean {
  return box.top < line.bottom && box.top + box.height > line.top;
}

/**
 * Extend typographic bands so they meet at the shared edge of neighbouring
 * selected lines. A real gap (a heading's padding) is left alone: only lines
 * whose content boxes already touch define a seam.
 */
export function closeSeams(boxes: Box[], lines: LineBox[]): Box[] {
  if (boxes.length === 0 || lines.length < 2) {
    return boxes;
  }
  const out = boxes.map((box) => ({ ...box }));
  const sorted = [...lines].sort((a, b) => a.top - b.top);
  for (let i = 1; i < sorted.length; i++) {
    const above = sorted[i - 1]!;
    const below = sorted[i]!;
    if (
      above.widget ||
      below.widget ||
      Math.abs(below.top - above.bottom) >= TOUCH
    ) {
      continue;
    }
    closeSeam(out, above, below);
  }
  closeWidgetSeams(out, sorted);
  return out;
}

/**
 * Close typographic gaps that straddle the shared edge of two touching lines.
 * Only the last row of the line above and the first row of the line below
 * move: pulling every wrapped row to the seam stretched a long last row
 * across the shorter ones, so they no longer hugged their own text.
 */
function closeSeam(boxes: Box[], above: LineBox, below: LineBox): void {
  const y = (above.bottom + below.top) / 2;
  const uppers = boxes.filter((box) => inLine(box, above));
  const lowers = boxes.filter((box) => inLine(box, below));
  if (uppers.length === 0 || lowers.length === 0) {
    return;
  }
  const lastBottom = Math.max(...uppers.map((box) => box.top + box.height));
  const firstTop = Math.min(...lowers.map((box) => box.top));
  const facingUpper = uppers.filter(
    (box) => Math.abs(box.top + box.height - lastBottom) < TOUCH,
  );
  const facingLower = lowers.filter(
    (box) => Math.abs(box.top - firstTop) < TOUCH,
  );
  for (const upper of facingUpper) {
    for (const lower of facingLower) {
      if (!overlapsX(upper, lower)) {
        continue;
      }
      const bottom = upper.top + upper.height;
      if (bottom >= lower.top - 0.1) {
        continue;
      }
      upper.height = y - upper.top;
      lower.height += lower.top - y;
      lower.top = y;
    }
  }
}

/**
 * Close typographic leading against a following still-rendered widget.
 * A selected empty line between the text and the widget is part of the
 * seam: the text band itself meets the widget, even when the empty-line
 * stub and the widget do not overlap horizontally (a centred formula),
 * so the stub is not left as a disconnected pill.
 */
function closeWidgetSeams(boxes: Box[], lines: LineBox[]): void {
  for (let i = 0; i < lines.length; i++) {
    const widget = lines[i]!;
    if (!widget.widget) {
      continue;
    }
    const chain = touchingLinesAbove(lines, i);
    if (chain.length === 0) {
      continue;
    }
    let textIndex = -1;
    for (let j = chain.length - 1; j >= 0; j--) {
      if (!chain[j]!.empty) {
        textIndex = j;
        break;
      }
    }
    const edge = widgetEdge(boxes, widget);
    if (textIndex < 0) {
      for (const line of chain) {
        stretchBoxes(boxes, line, undefined, edge);
      }
      continue;
    }
    const band = extendTextToWidget(boxes, chain[textIndex]!, edge);
    if (!band) {
      continue;
    }
    joinEmptyLineToBand(boxes, chain.slice(textIndex + 1), band);
  }
}

/** Selected lines that already touch, from the one just above `at` up. */
function touchingLinesAbove(lines: LineBox[], at: number): LineBox[] {
  const chain: LineBox[] = [];
  let nextTop = lines[at]!.top;
  for (let i = at - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (line.widget || Math.abs(nextTop - line.bottom) >= WIDGET_TOUCH) {
      break;
    }
    chain.push(line);
    nextTop = line.top;
  }
  return chain.reverse();
}

/**
 * The widget's visible content top (`edge`), else the top of its tint,
 * else the block's top.
 */
function widgetEdge(boxes: Box[], widget: LineBox): number {
  if (widget.edge !== undefined) {
    return widget.edge;
  }
  const lowers = boxes.filter((box) => inLine(box, widget));
  return lowers.length > 0
    ? Math.min(...lowers.map((box) => box.top))
    : widget.top;
}

/**
 * Grow the last typographic row of a text line down to the widget's edge.
 * Returns that row's span when at least one band meets the widget.
 */
function extendTextToWidget(
  boxes: Box[],
  text: LineBox,
  edge: number,
): { top: number; bottom: number } | undefined {
  const uppers = boxes.filter((box) => inLine(box, text));
  if (uppers.length === 0) {
    return undefined;
  }
  const lastBottom = Math.max(...uppers.map((box) => box.top + box.height));
  const facing = uppers.filter(
    (box) => Math.abs(box.top + box.height - lastBottom) < TOUCH,
  );
  let top = Infinity;
  for (const upper of facing) {
    top = Math.min(top, upper.top);
    if (upper.top + upper.height < edge - 0.1) {
      upper.height = edge - upper.top;
    }
  }
  return top === Infinity ? undefined : { top, bottom: edge };
}

/**
 * Fold a selected empty line into the text band that now meets the widget:
 * overlapping pills join the same span; a leftover stub that does not
 * overlap the band (a mid-line selection) is dropped, not left as a pill.
 */
function joinEmptyLineToBand(
  boxes: Box[],
  emptyLines: LineBox[],
  band: { top: number; bottom: number },
): void {
  // Snapshot before the extended text band overlaps these lines.
  const local: Box[] = [];
  for (const line of emptyLines) {
    for (const box of boxes) {
      if (inLine(box, line) && !local.includes(box)) {
        local.push(box);
      }
    }
  }
  const text = boxes.filter(
    (box) => !local.includes(box) && Math.abs(box.top - band.top) < TOUCH,
  );
  const drop: Box[] = [];
  for (const box of local) {
    if (box.width <= STUB && !text.some((other) => overlapsX(other, box))) {
      drop.push(box);
      continue;
    }
    box.top = band.top;
    box.height = band.bottom - band.top;
  }
  for (const box of drop) {
    const at = boxes.indexOf(box);
    if (at >= 0) {
      boxes.splice(at, 1);
    }
  }
}

/** Move a line's boxes so their top and/or bottom sit on the given edges. */
function stretchBoxes(
  boxes: Box[],
  line: LineBox,
  top: number | undefined,
  bottom: number,
): void {
  for (const box of boxes) {
    if (!inLine(box, line)) {
      continue;
    }
    const nextTop = top ?? box.top;
    if (nextTop < bottom) {
      box.top = nextTop;
      box.height = bottom - nextTop;
    }
  }
}

/** One rounded selection rectangle and the corners another one covers. */
export interface ShapedBox extends Box {
  /** `tl`, `tr`, `bl`, `br`: corners that stay square. */
  square: string[];
}

/**
 * Join runs on the same row that touch: a line's text and the stub for its
 * line break are drawn as two rectangles but read as one band, and rounding
 * them separately would pinch the band where they meet.
 */
export function joinTouchingRuns(boxes: Box[]): Box[] {
  const sorted = [...boxes].sort((a, b) => a.top - b.top || a.left - b.left);
  const out: Box[] = [];
  for (const box of sorted) {
    const last = out[out.length - 1];
    if (
      last &&
      Math.abs(last.top - box.top) < TOUCH &&
      Math.abs(last.height - box.height) < TOUCH &&
      box.left <= last.left + last.width + TOUCH
    ) {
      const right = Math.max(last.left + last.width, box.left + box.width);
      last.width = right - last.left;
    } else {
      out.push({ ...box });
    }
  }
  return out;
}

/** Whether `other` sits directly on `edge` (the top or bottom) of `box`. */
function touches(box: Box, other: Box, edge: "top" | "bottom"): boolean {
  return edge === "top"
    ? Math.abs(other.top + other.height - box.top) < TOUCH
    : Math.abs(box.top + box.height - other.top) < TOUCH;
}

/** Whether `other` spans at least a radius inward from `box`'s left or right corner. */
function coversCorner(box: Box, other: Box, side: "left" | "right"): boolean {
  const right = box.left + box.width;
  const otherRight = other.left + other.width;
  return side === "left"
    ? other.left <= box.left + 0.5 && otherRight >= box.left + SELECTION_RADIUS
    : otherRight >= right - 0.5 && other.left <= right - SELECTION_RADIUS;
}

/**
 * Round each rectangle's corners except where a rectangle on the row above
 * or below continues past it, so a multi-line selection reads as one block
 * with rounded outer corners, like VS Code's and Obsidian's.
 */
export function shapeSelection(boxes: Box[]): ShapedBox[] {
  const joined = joinTouchingRuns(boxes);
  return joined.map((box) => {
    const square: string[] = [];
    for (const [edge, prefix] of [
      ["top", "t"],
      ["bottom", "b"],
    ] as const) {
      const neighbours = joined.filter(
        (other) => other !== box && touches(box, other, edge),
      );
      if (neighbours.some((other) => coversCorner(box, other, "left"))) {
        square.push(`${prefix}l`);
      }
      if (neighbours.some((other) => coversCorner(box, other, "right"))) {
        square.push(`${prefix}r`);
      }
    }
    return { ...box, square };
  });
}

/** A list item's marker after its indentation: `-`, `*`, `+`, `1.` or `1)`. */
const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;

/**
 * How far into a list line its tint starts: past the indentation, at the
 * marker. Live Preview draws that indentation as indent guides, not text, so
 * tinting it would paint a block in front of the marker. Other lines start
 * at 0.
 */
export function listIndentEnd(lineText: string): number {
  return LIST_ITEM.exec(lineText)?.[1]?.length ?? 0;
}

/** Where a selection's caret sits, in the same coordinates as the boxes. */
export interface CaretPoint {
  x: number;
  y: number;
}

/**
 * Square the corners on the side where a caret meets the selection, as VS
 * Code does: a rounded corner beside the caret leaves a notch between the
 * caret and the tint. `tolerance` covers a Vim visual selection, which tints
 * the character under the caret, so the caret can sit up to one character
 * inside the box's edge.
 */
export function squareAtCarets(
  boxes: ShapedBox[],
  carets: CaretPoint[],
  tolerance: number,
): ShapedBox[] {
  return boxes.map((box) => {
    const square = new Set(box.square);
    const right = box.left + box.width;
    for (const caret of carets) {
      if (caret.y < box.top || caret.y > box.top + box.height) {
        continue;
      }
      if (Math.abs(caret.x - box.left) <= tolerance) {
        square.add("tl").add("bl");
      }
      if (Math.abs(caret.x - right) <= tolerance) {
        square.add("tr").add("br");
      }
    }
    return { ...box, square: [...square] };
  });
}
