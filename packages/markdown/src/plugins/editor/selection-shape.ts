/**
 * The shape of the drawn selection, as pure geometry: which rectangles join
 * into one, where a rendered widget's neighbours meet it, and where a list
 * line's tint starts. selection-layer.ts measures the rectangles; this
 * decides how they look, so it is testable without a DOM. The corners are
 * square, as in Obsidian.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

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
 * Extend the bands next to a still-rendered widget so they meet it. The text
 * rows already fill their line-height boxes, so consecutive text lines meet
 * on their own, and a real gap (a heading's padding) stays open; only a
 * widget's painted edge can sit apart from the line above it.
 */
export function closeSeams(boxes: Box[], lines: LineBox[]): Box[] {
  if (boxes.length === 0 || lines.length < 2) {
    return boxes;
  }
  const out = boxes.map((box) => ({ ...box }));
  closeWidgetSeams(
    out,
    [...lines].sort((a, b) => a.top - b.top),
  );
  return out;
}

/**
 * Close the gap against a following still-rendered widget.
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
