import { BlockType, type BlockInfo, type EditorView } from "@codemirror/view";
import { paintsBox, spacing } from "./block-geometry";

/**
 * A text block's visual rows: the line-height boxes the selection tint fills,
 * and the rows a line caret that fills its line is drawn in.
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

/**
 * Atom boxes. A wrapper's own boxes are only the line's strut, so an image or
 * formula that overflows it is measured through its in-flow replaced
 * descendants, which keeps the row they make taller covered.
 */
function atomRects(element: Element): DOMRect[] {
  const style = getComputedStyle(element);
  const painted = paintsBox(style);
  const rects = shrinkAtomPadding(element, style, painted);
  if (rects.length === 0 || painted) {
    return rects;
  }
  const ink = replacedInk(element);
  return ink.length > 0 ? ink : rects;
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
export function flowRects(range: Range): DOMRect[] {
  const root = range.commonAncestorContainer;
  const cache = new Map<Element, boolean>();
  const rects: DOMRect[] = [];
  const doc = root.ownerDocument ?? document;
  const enclosing = enclosingAtom(root, cache);
  if (enclosing !== undefined) {
    return enclosing ? atomRects(enclosing) : [];
  }
  const ctx: Flow = { range, part: doc.createRange(), cache, rects, root };
  const childrenInRange = rangeChildren(range);
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushTextRects(node, ctx);
      return;
    }
    if (!(node instanceof Element) || skipElement(node, ctx)) {
      return;
    }
    const [first, end] = childrenInRange(node);
    for (let child = first; child && child !== end; child = child.nextSibling) {
      visit(child);
    }
  };
  visit(root);
  return rects;
}

/**
 * The children of a node in `range` that are in it too, as the first and the
 * one after the last. Found from the two boundaries: `intersectsNode` counts a
 * node's preceding siblings, which made a long line's measure quadratic.
 */
function rangeChildren(range: Range) {
  // Per ancestor of each boundary, the child that leads to it.
  const path = (container: Node) => {
    const children = new Map<Node, Node>();
    for (let node = container; node.parentNode; node = node.parentNode) {
      children.set(node.parentNode, node);
    }
    return children;
  };
  const starts = path(range.startContainer);
  const ends = path(range.endContainer);
  return (node: Node): [Node | null, Node | null] => {
    const first =
      node === range.startContainer
        ? (node.childNodes[range.startOffset] ?? null)
        : (starts.get(node) ?? node.firstChild);
    const end =
      node === range.endContainer
        ? (node.childNodes[range.endOffset] ?? null)
        : (ends.get(node)?.nextSibling ?? null);
    return [first, end];
  };
}

interface Flow {
  range: Range;
  part: Range;
  cache: Map<Element, boolean>;
  rects: DOMRect[];
  root: Node;
}

/** Skip out-of-flow, spacers and atoms; record empty elements' boxes. */
function skipElement(node: Element, ctx: Flow): boolean {
  if (node !== ctx.root) {
    if (outOfFlow(node, ctx.cache) || layoutSpacer(node)) {
      return true;
    }
    if (atomic(node)) {
      ctx.rects.push(...atomRects(node));
      return true;
    }
  }
  if (node.firstChild || node === ctx.root) {
    return false;
  }
  ctx.rects.push(...node.getClientRects());
  return true;
}

function pushTextRects(node: Node, ctx: Flow): void {
  const { range, part, rects } = ctx;
  part.setStart(node, node === range.startContainer ? range.startOffset : 0);
  part.setEnd(
    node,
    node === range.endContainer ? range.endOffset : (node as Text).length,
  );
  rects.push(...part.getClientRects());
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

/**
 * A text block's visual rows, measured from the browser's own layout: the
 * line's boxes are grouped into rows by vertical overlap, and each row's band
 * runs from the midpoint of the gap above it to the midpoint of the gap below
 * (the line box's edges for the first and last), so the bands tile the line
 * exactly, whatever the font, size or line height, and a row with a taller
 * inline (a formula, an image) gets its real height. The line box is the
 * line-height box, without the padding a heading keeps above its text, so
 * the bands of consecutive plain lines meet, as Obsidian's do.
 */
export function visualRows(view: EditorView, block: BlockInfo): Row[] {
  // The line's own box, not the height map: CodeMirror's block heights can
  // still be estimates when the layer measures, which stretched the last
  // band past the line.
  const { top, bottom } = lineContentBox(view, block);
  const range = domRange(view, block.from, block.to);
  const boxes = range ? flowRects(range).filter((r) => r.height > 0) : [];
  const rows = clusterRows(boxes);
  if (rows.length === 0) {
    return [{ top, bottom, content: [] }];
  }
  const bands: Row[] = rows.map((row, i) => ({
    top: i === 0 ? top : (rows[i - 1]!.bottom + row.top) / 2,
    bottom:
      i === rows.length - 1 ? bottom : (row.bottom + rows[i + 1]!.top) / 2,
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
 * The row band around `glyph` at `pos`: the whole line box on a one-row line,
 * else the visual row that holds the glyph. The built-in editor's caret
 * fills the line height, so a caret that does the same (`vscodevim`) is
 * drawn in it. Null off a rendered text line.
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
  return rowOf(visualRows(view, block), glyph);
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
