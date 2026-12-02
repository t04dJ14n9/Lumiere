import { BlockType, type BlockInfo, type EditorView } from "@codemirror/view";
import { paintsBox, spacing } from "./block-geometry";
import { clusterRows, tightenTextRect } from "./selection-ink";

/** A text block's visual rows; the selection tint and the caret share them. */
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

/** A list item's 1lh indent spacer: width only, must not stretch the row. */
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

/** Replaced content, math, or a contenteditable=false widget: one box. */
function atomic(element: Element): boolean {
  return (
    ATOMIC_TAGS.has(element.localName) ||
    element.getAttribute("contenteditable") === "false" ||
    element.classList.contains("MathJax") ||
    element.classList.contains("katex")
  );
}

/** Atom boxes: typographic font box, or in-flow replaced descendants. */
function atomRects(element: Element, scaleY = 1): DOMRect[] {
  const style = getComputedStyle(element);
  const painted = paintsBox(style);
  const rects = shrinkAtomPadding(element, style, painted);
  if (rects.length === 0 || painted) {
    return rects;
  }
  const ink = replacedInk(element);
  return ink.length > 0
    ? ink
    : rects.map((rect) => tightenTextRect(rect, style, scaleY));
}

/** In-flow replaced/math boxes of `element`, or of itself when it is one. */
function replacedInk(element: Element): DOMRect[] {
  const sel = `${[...ATOMIC_TAGS].join(",")}, .MathJax, .katex`;
  const nodes = [
    ...(ATOMIC_TAGS.has(element.localName) ||
    element.classList.contains("MathJax") ||
    element.classList.contains("katex")
      ? [element]
      : []),
    ...element.querySelectorAll(sel),
  ];
  const cache = new Map<Element, boolean>();
  const rects: DOMRect[] = [];
  for (const node of nodes) {
    let skip = false;
    for (
      let el: Element | null = node;
      el && el !== element;
      el = el.parentElement
    ) {
      if (outOfFlow(el, cache)) {
        skip = true;
        break;
      }
    }
    if (skip || outOfFlow(node, cache)) {
      continue;
    }
    for (const rect of node.getClientRects()) {
      if (rect.width > 0 && rect.height > 0) {
        rects.push(rect);
      }
    }
  }
  return rects;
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

/** Outermost atom around `root`, or null if out of flow, else undefined. */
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
 * Layout boxes of text and atomic inlines in `range`, skipping out-of-flow
 * subtrees. An inline formula contributes its box, not its SVG glyphs.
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
 * Visual rows: typographic boxes clustered by overlap, mid-gap tiled
 * between wraps, taller inlines kept. Neighbouring lines are seamed later.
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
 * The caret's band around `glyph` at `pos`: the whole line box on a one-row
 * line, else the visual row that holds the glyph, stretched to the line box
 * on the first and last rows. The built-in editor's caret fills the line
 * height, so the caret keeps the leading the selection tint hugs away (#1007).
 * Null off a rendered text line.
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
  const box = lineContentBox(view, block);
  // A one-row line is its own band, so the caret need not measure the text
  // on every move. Judged by line-height, not the glyph: a CJK fallback glyph
  // can be as tall as the line-height.
  if (
    isSingleRow(
      box.bottom - box.top,
      cssLineHeight(line),
      glyph.bottom - glyph.top,
    )
  ) {
    return box;
  }
  return lineHeightRow(visualRows(view, block), glyph, box);
}

/**
 * The row of `rows` that holds `glyph`, with the first row reaching up to the
 * line box's top and the last down to its bottom. `rows` hug the text, but
 * the caret fills the line height like the built-in editor's.
 */
export function lineHeightRow(
  rows: readonly Row[],
  glyph: { top: number; bottom: number },
  line: { top: number; bottom: number },
): { top: number; bottom: number } {
  const row = rowOf([...rows], glyph);
  return {
    top: row === rows[0] ? Math.min(line.top, row.top) : row.top,
    bottom:
      row === rows[rows.length - 1]
        ? Math.max(line.bottom, row.bottom)
        : row.bottom,
  };
}

/** The line's computed line-height in pixels, or undefined for `normal`. */
function cssLineHeight(line: HTMLElement): number | undefined {
  const value = parseFloat(getComputedStyle(line).lineHeight);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** True when the line box is under one and a half line-heights (or glyphs). */
export function isSingleRow(
  lineBoxHeight: number,
  lineHeight: number | undefined,
  glyphHeight: number,
): boolean {
  return lineBoxHeight < 1.5 * (lineHeight ?? glyphHeight);
}
