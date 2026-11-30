import { BlockType, type BlockInfo, type EditorView } from "@codemirror/view";
import { paintsBox, spacing } from "./block-geometry";
import {
  clusterRows,
  leadingInset,
  tightenTextRect,
  typographicHeight,
} from "./selection-ink";

/**
 * A text block's visual rows, measured from the browser's own layout. The
 * selection layer tints by these rows, and the caret takes the height of the
 * row it sits on, so the two always line up.
 */
export interface Row {
  top: number;
  bottom: number;
  /** Horizontal extents of all the line's content on this row. */
  content: { left: number; right: number }[];
}

/** A Range over `from`..`to`, or null when the DOM can't express it. */
export function domRange(
  view: EditorView,
  from: number,
  to: number,
): Range | null {
  const start = view.domAtPos(from);
  const end = view.domAtPos(to);
  const range = document.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch {
    return null;
  }
  return range;
}

/** Marks a subtree that is not document text (a preview, tooltip, popover). */
export const SELECTION_IGNORE = "data-mw-selection-ignore";

/** Whether `element` lays out outside the line's text flow. */
export function outOfFlow(
  element: Element,
  cache: Map<Element, boolean>,
): boolean {
  let known = cache.get(element);
  if (known === undefined) {
    const style = getComputedStyle(element);
    known =
      element.hasAttribute(SELECTION_IGNORE) ||
      element.getAttribute("role") === "tooltip" ||
      style.position === "absolute" ||
      style.position === "fixed" ||
      style.display === "none";
    cache.set(element, known);
  }
  return known;
}

/**
 * Whether `element` only reserves horizontal space: a list item's indent
 * widget is 1lh tall but paints no glyphs, and must not stretch the row.
 */
function layoutSpacer(element: Element): boolean {
  return element.classList.contains("md-list-indent");
}

/** Replaced or rendered inline content measured as one box, never inside. */
export const ATOMIC_TAGS = new Set([
  "svg",
  "img",
  "canvas",
  "math",
  "video",
  "audio",
  "iframe",
  "object",
  "embed",
  "picture",
  "input",
  "button",
  "select",
  "textarea",
  "mjx-container",
]);

/**
 * Whether `element` is atomic inline content: a replaced element, a math
 * container (MathJax, KaTeX), or a widget (contenteditable=false). Its own
 * layout boxes stand for it; its internals (SVG paths, glyph groups, a
 * widget's parts) are drawing details, not document rows.
 */
function atomic(element: Element): boolean {
  return (
    ATOMIC_TAGS.has(element.localName) ||
    element.getAttribute("contenteditable") === "false" ||
    element.classList.contains("MathJax") ||
    element.classList.contains("katex")
  );
}

/**
 * An atom's layout boxes, less the inline padding of one that paints nothing
 * there: a list bullet pads its glyph out into the hanging indent, and that
 * empty space is not the bullet. A button or chip that fills its padding
 * keeps it.
 */
function atomRects(element: Element, scaleY = 1): DOMRect[] {
  const style = getComputedStyle(element);
  const painted = paintsBox(style);
  const rects = shrinkAtomPadding(element, style, painted);
  if (rects.length === 0 || painted || ATOMIC_TAGS.has(element.localName)) {
    return rects;
  }
  return rects.map((rect) => tightenTextRect(rect, style, scaleY));
}

/** Trim unpainted inline padding from an atom's fragments (a bullet's hang). */
function shrinkAtomPadding(
  element: Element,
  style: CSSStyleDeclaration,
  painted: boolean,
): DOMRect[] {
  const rects = [...element.getClientRects()];
  const start = parseFloat(style.paddingInlineStart) || 0;
  const end = parseFloat(style.paddingInlineEnd) || 0;
  if (rects.length === 0 || (start === 0 && end === 0) || painted) {
    return rects;
  }
  // Padding is in CSS pixels; the rects are in zoomed client pixels.
  const width = element instanceof HTMLElement ? element.offsetWidth : 0;
  const scale = width > 0 ? element.getBoundingClientRect().width / width : 1;
  const rtl = style.direction === "rtl";
  const left = (rtl ? end : start) * scale;
  const right = (rtl ? start : end) * scale;
  return rects.map((rect, i) => {
    const inLeft = i === 0 ? left : 0;
    const inRight = i === rects.length - 1 ? right : 0;
    const width = Math.max(0, rect.width - inLeft - inRight);
    return new DOMRect(rect.left + inLeft, rect.top, width, rect.height);
  });
}

/**
 * Checks the range root and its ancestors up to the line: inside out-of-flow
 * content nothing counts (null); inside atomic content the outermost atom
 * stands for the range; otherwise undefined.
 */
function enclosingAtom(
  root: Node,
  cache: Map<Element, boolean>,
): Element | null | undefined {
  let atom: Element | undefined;
  for (
    let el: Element | null =
      root instanceof Element ? root : root.parentElement;
    el;
    el = el.parentElement
  ) {
    if (el.classList.contains("cm-line")) {
      break;
    }
    if (outOfFlow(el, cache)) {
      return null;
    }
    if (atomic(el)) {
      atom = el;
    }
  }
  return atom;
}

/**
 * The layout boxes of the document content in `range`: text nodes (clipped
 * to the range) and atomic inline content (one box per fragment of the
 * outer element), skipping any subtree that is out of flow (absolutely or
 * fixed positioned, hidden, a tooltip, or marked SELECTION_IGNORE). An open
 * footnote preview adds nothing; an inline formula adds its own box, not
 * its SVG's glyphs.
 */
export function flowRects(range: Range, scaleY = 1): DOMRect[] {
  const root = range.commonAncestorContainer;
  const cache = new Map<Element, boolean>();
  const rects: DOMRect[] = [];
  const doc = root.ownerDocument ?? document;
  const enclosing = enclosingAtom(root, cache);
  if (enclosing !== undefined) {
    return enclosing ? atomRects(enclosing, scaleY) : [];
  }
  const ctx: Flow = {
    range,
    part: doc.createRange(),
    cache,
    rects,
    scaleY,
    root,
  };
  const visit = (node: Node): void => {
    if (!range.intersectsNode(node)) {
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      pushTextRects(node, ctx);
      return;
    }
    if (!(node instanceof Element) || skipElement(node, ctx)) {
      return;
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      visit(child);
    }
  };
  visit(root);
  return rects;
}

interface Flow {
  range: Range;
  part: Range;
  cache: Map<Element, boolean>;
  rects: DOMRect[];
  scaleY: number;
  root: Node;
}

/** Skip out-of-flow, spacers and atoms; record empty typographic boxes. */
function skipElement(node: Element, ctx: Flow): boolean {
  if (node !== ctx.root) {
    if (outOfFlow(node, ctx.cache) || layoutSpacer(node)) {
      return true;
    }
    if (atomic(node)) {
      ctx.rects.push(...atomRects(node, ctx.scaleY));
      return true;
    }
  }
  if (node.firstChild || node === ctx.root) {
    return false;
  }
  const style = getComputedStyle(node);
  for (const rect of node.getClientRects()) {
    ctx.rects.push(
      paintsBox(style) ? rect : tightenTextRect(rect, style, ctx.scaleY),
    );
  }
  return true;
}

function pushTextRects(node: Node, ctx: Flow): void {
  const { range, part, rects, scaleY } = ctx;
  part.setStart(node, node === range.startContainer ? range.startOffset : 0);
  part.setEnd(
    node,
    node === range.endContainer ? range.endOffset : (node as Text).length,
  );
  const style = node.parentElement
    ? getComputedStyle(node.parentElement)
    : undefined;
  for (const rect of part.getClientRects()) {
    rects.push(style ? tightenTextRect(rect, style, scaleY) : rect);
  }
}

/** The rendered .cm-line for a text block, if it is in the DOM. */
export function lineElement(
  view: EditorView,
  block: BlockInfo,
): HTMLElement | null {
  let node: Node | null = view.domAtPos(block.from).node;
  while (node && node !== view.contentDOM) {
    if (node instanceof HTMLElement && node.classList.contains("cm-line")) {
      return node;
    }
    node = node.parentNode;
  }
  return null;
}

/** The line's content box in client pixels, with padding > 2px removed. */
export function lineContentBox(
  view: EditorView,
  block: BlockInfo,
): { top: number; bottom: number } {
  const line = lineElement(view, block);
  const box = line?.getBoundingClientRect();
  const pad = line ? spacing(line) : { top: 0, bottom: 0 };
  const top = box ? box.top + pad.top : block.top + view.documentTop;
  return { top, bottom: box ? box.bottom - pad.bottom : top + block.height };
}

/**
 * The visual rows of a text block: typographic boxes grouped by vertical
 * overlap, mid-gap tiled between wrapped rows, first and last hugging the
 * font box so the tint has no empty band above the glyphs. A taller inline
 * keeps its height. Neighbouring selected lines are seamed later.
 */
export function visualRows(view: EditorView, block: BlockInfo): Row[] {
  const { top, bottom } = lineContentBox(view, block);
  const range = domRange(view, block.from, block.to);
  const boxes = range
    ? flowRects(range, view.scaleY).filter((r) => r.height > 0)
    : [];
  const rows = clusterRows(boxes);
  if (rows.length === 0) {
    return [{ top, bottom, content: [] }];
  }
  // Hug the typographic box on the first and last rows; tile mid-gaps
  // between wrapped rows so they stay one outline.
  const bands: Row[] = rows.map((row, i) => ({
    top: i === 0 ? row.top : (rows[i - 1]!.bottom + row.top) / 2,
    bottom:
      i === rows.length - 1 ? row.bottom : (row.bottom + rows[i + 1]!.top) / 2,
    content: [],
  }));
  for (const box of boxes) {
    if (box.width > 0) {
      rowOf(bands, box).content.push({ left: box.left, right: box.right });
    }
  }
  return bands;
}

/** The row whose band holds a box's vertical centre. */
export function rowOf(rows: Row[], box: { top: number; bottom: number }): Row {
  const mid = (box.top + box.bottom) / 2;
  return (
    rows.find((row) => mid >= row.top && mid < row.bottom) ??
    (mid < rows[0]!.top ? rows[0]! : rows[rows.length - 1]!)
  );
}

/**
 * The selection's row band around `glyph` (the character at `pos`), in client
 * pixels: the line's box when the line is one row, else the visual row that
 * holds the glyph. A caret drawn in this band is exactly as tall as the tint
 * beside it, even on a line that inline code or a formula makes taller than
 * its line height. Null outside a rendered text line.
 */
export function rowBandAt(
  view: EditorView,
  pos: number,
  glyph: { top: number; bottom: number },
): { top: number; bottom: number } | null {
  const outer = view.lineBlockAt(pos);
  const parts = Array.isArray(outer.type) ? outer.type : [outer];
  const block = parts.find(
    (part) =>
      part.type === BlockType.Text && part.from <= pos && pos <= part.to,
  );
  const line = block && lineElement(view, block);
  if (!block || !line) {
    return null;
  }
  const { top, bottom } = lineContentBox(view, block);
  const lineHeight = cssLineHeight(line);
  // A line one row tall: inset leading so the caret matches the tint,
  // without measuring every text node. Judged by the line's line-height,
  // not the glyph: a CJK fallback glyph can be as tall as the line-height,
  // and two wrapped rows (a table cell's) then measured "under two glyphs
  // tall". A row that inline code makes taller than the line-height is
  // measured so that extra height is kept.
  if (
    !isSingleRow(bottom - top, lineHeight, glyph.bottom - glyph.top) ||
    (lineHeight !== undefined && bottom - top > lineHeight + 2)
  ) {
    return rowOf(visualRows(view, block), glyph);
  }
  const inset = leadingInset(
    bottom - top,
    typographicHeight(getComputedStyle(line)) * view.scaleY,
  );
  return inset > 0.25
    ? { top: top + inset, bottom: bottom - inset }
    : { top, bottom };
}

/** The line's computed line-height in pixels, or undefined for `normal`. */
function cssLineHeight(line: HTMLElement): number | undefined {
  const value = parseFloat(getComputedStyle(line).lineHeight);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Whether a line box this tall holds one visual row. A second row adds a whole
 * line-height, so anything under one and a half rows is one; without a CSS
 * line-height the glyph's height stands in for it.
 */
export function isSingleRow(
  lineBoxHeight: number,
  lineHeight: number | undefined,
  glyphHeight: number,
): boolean {
  return lineBoxHeight < 1.5 * (lineHeight ?? glyphHeight);
}
