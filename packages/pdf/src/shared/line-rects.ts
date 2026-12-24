/**
 * The box of one line of a passage, which a backlink overlay paints. Pure
 * data; the viewer reads the passage's boxes from the page's text layout.
 */

/** One line's box of a passage, in points from the page's top-left. */
export interface SegmentRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The boxes with those of one line joined, as PDF++ draws them: a font change
 * or a subscript starts a box of its own, and a highlight of many small boxes
 * is hard to read through. `rects` are in the text's order. Only a box to the
 * right joins, so that lines of vertical text, side by side, stay apart.
 */
export function joinLines(rects: readonly SegmentRect[]): SegmentRect[] {
  const lines: SegmentRect[] = [];
  for (const rect of rects) {
    const line = lines.at(-1);
    if (line && isSameLine(line, rect)) {
      const x = Math.min(line.x, rect.x);
      const y = Math.min(line.y, rect.y);
      lines[lines.length - 1] = {
        x,
        y,
        w: Math.max(line.x + line.w, rect.x + rect.w) - x,
        h: Math.max(line.y + line.h, rect.y + rect.h) - y,
      };
    } else {
      lines.push(rect);
    }
  }
  return lines;
}

/** `next` is to the right of `line`'s start and beside it for half its height. */
function isSameLine(line: SegmentRect, next: SegmentRect): boolean {
  const beside =
    Math.min(line.y + line.h, next.y + next.h) - Math.max(line.y, next.y);
  return next.x >= line.x && beside >= Math.min(line.h, next.h) / 2;
}
