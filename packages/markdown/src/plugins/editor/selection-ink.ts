/**
 * Typographic tightening of selection row boxes: drop line-height leading so
 * the tint hugs the font box, not the taller .cm-line band.
 */

/** How much to inset each end of a layout box to reach the typographic font box. */
export function leadingInset(boxHeight: number, fontHeight: number): number {
  if (!(fontHeight > 0) || boxHeight <= fontHeight + 0.5) {
    return 0;
  }
  return (boxHeight - fontHeight) / 2;
}

const fontHeights = new Map<string, number>();
let measureCanvas: HTMLCanvasElement | undefined;

/**
 * The font's typographic height (ascent + descent) in CSS pixels, from the
 * canvas font bounding box, or the font-size when that metric is missing.
 */
export function typographicHeight(style: CSSStyleDeclaration): number {
  const size = parseFloat(style.fontSize);
  if (!(size > 0)) {
    return 0;
  }
  const key = `${style.fontStyle}|${style.fontWeight}|${style.fontSize}|${style.fontFamily}`;
  const known = fontHeights.get(key);
  if (known !== undefined) {
    return known;
  }
  const height = measureFontHeight(style, size);
  fontHeights.set(key, height);
  return height;
}

function measureFontHeight(
  style: CSSStyleDeclaration,
  fallback: number,
): number {
  if (typeof document === "undefined") {
    return fallback;
  }
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) {
    return fallback;
  }
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const metrics = ctx.measureText("Hg文");
  const height = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
  return height > 0 ? height : fallback;
}

/**
 * Shrink a text layout box by its line-height leading. `scale` maps CSS font
 * pixels to the same space as the rect (CodeMirror's view.scaleY when zoomed).
 */
export function tightenTextRect(
  rect: DOMRect,
  style: CSSStyleDeclaration,
  scale = 1,
): DOMRect {
  const inset = leadingInset(rect.height, typographicHeight(style) * scale);
  if (inset <= 0) {
    return rect;
  }
  return new DOMRect(
    rect.left,
    rect.top + inset,
    rect.width,
    rect.height - 2 * inset,
  );
}

/** Group layout boxes into rows by vertical overlap, top to bottom. */
export function clusterRows(
  boxes: { top: number; bottom: number }[],
): { top: number; bottom: number }[] {
  const rows: { top: number; bottom: number }[] = [];
  for (const box of [...boxes].sort((a, b) => a.top - b.top)) {
    const mid = (box.top + box.bottom) / 2;
    const row = rows.find((row) => mid >= row.top && mid <= row.bottom);
    if (row) {
      row.top = Math.min(row.top, box.top);
      row.bottom = Math.max(row.bottom, box.bottom);
    } else {
      rows.push({ top: box.top, bottom: box.bottom });
    }
  }
  return rows.sort((a, b) => a.top - b.top);
}
