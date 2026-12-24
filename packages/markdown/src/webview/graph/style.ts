/**
 * How a graph is drawn: sizes, label fade, and hover, as plain values.
 * Sigma applies them. Nothing here reads the DOM, so the rules can be tested
 * without a canvas. Link count uses a square root so a hub grows, then stops.
 * Names sit under the dot. A small neighbourhood names every note; a crowded
 * one keeps the focus and the hubs until the camera moves in.
 */

export interface GraphTheme {
  label: string;
  edge: string;
  accent: string;
  font: string;
  /** A missing note's dot. */
  missing: string;
}

export interface ThemeInput {
  foreground: string;
  border: string;
  accent: string;
  font: string;
  /** The theme's muted text colour; the foreground stands in without it. */
  faint?: string;
}

export interface HoverRef {
  id: string | undefined;
  kept: ReadonlySet<string>;
  /**
   * Nodes in the snapshot being drawn. Set before Sigma rebuilds the graph:
   * it adds nodes one at a time, so `graph.order` mid-build is not the total.
   */
  nodeCount: number;
}

export interface NodeRef {
  id: string;
  focus: boolean;
}

export interface NodeLook {
  opacity: number;
  labelVisibility: "auto" | "visible" | "hidden";
  zIndex: number;
}

export interface EdgeRef {
  source: string;
  target: string;
}

export interface EdgeLook {
  color: string;
  opacity: number;
  zIndex: number;
}

/**
 * Sigma's label grid, in screen pixels at camera ratio 1.
 * The size gate sits above a leaf and below a hub, so a fitted crowded graph
 * names the focus (forced) and the biggest dots. Zooming in (a smaller ratio)
 * lets the gate through. Cells stay coarse so those names do not stack.
 */
export const LABEL_SETTINGS = {
  labelDensity: 0.5,
  labelGridCellSize: 180,
  labelRenderedSizeThreshold: 6.5,
} as const;

/**
 * A neighbourhood this small still reads as a list of names. Past it, the
 * size gate above takes over: Sigma cannot tell a spread-out octet from a
 * leaf in a 200-note graph, because both are drawn at camera ratio 1.
 */
export const READABLE_NODE_COUNT = 24;

/**
 * Characters before a title is cut. 18 keeps a centred 12px name inside a
 * narrow side bar; the hovered note keeps its full title.
 */
export const LABEL_CHAR_LIMIT = 18;

/**
 * Inset around the fitted dots, in screen pixels. Half of an 18-character
 * title at 12px is about 60px, so an edge dot's centred name stays in the
 * pane. Label boxes are not part of the fit: reserving one per note shrinks
 * a crowded drawing to a knot.
 */
export const STAGE_PADDING = 68;

/**
 * The inset for a pane of this size. A short side bar keeps half of each side
 * for the dots: a fixed inset of 68px collapses a 136px pane to one point.
 */
export function stagePaddingFor(width: number, height: number): number {
  const fit = Math.floor(Math.min(width, height) / 4);
  return Math.max(0, Math.min(STAGE_PADDING, fit));
}

// Obsidian's radius is in physical pixels; half of it is what a 2× screen shows.
const RADIUS_PER_ROOT = 3;
const RADIUS_MIN = 8;
const RADIUS_MAX = 30;
const PIXELS_PER_RADIUS = 2;
const NODE_RADIUS_MIN = RADIUS_MIN / PIXELS_PER_RADIUS;
const FADE_UP_TO = 5000;
/** Dots in a drawing this small keep their full size. */
const UNCROWDED = 500;
const FOCUS_BUMP = 2;
/** The ring stays inside the gap above the label. */
const RING_PADDING = 3.5;
const RING_WIDTH = 1.5;
const NO_PAINT = "rgba(0, 0, 0, 0)";
/** A pointer that moves this far while pressed is dragging. */
const CLICK_SLOP = 5;
const LABEL_SIZE = 12;
const EDGE_THICKNESS = 1;
const EDGE_THICKNESS_MAX = 1.6;
const DIM_OPACITY = 0.2;
const BORDER_EDGE_ALPHA = 0.55;
const TEXT_EDGE_ALPHA = 0.28;
/** Obsidian draws a missing note at half strength. */
const MISSING_ALPHA = 0.5;
const FALLBACK_LABEL = "#c8c8c8";
const FALLBACK_ACCENT = "#a882ff";
const FALLBACK_FONT = "sans-serif";

/** `degree` counts the neighbours a note links to and the notes that link it. */
export function nodeRadius(degree: number, focus: boolean): number {
  const grown = RADIUS_PER_ROOT * Math.sqrt(linkCount(degree) + 1);
  const radius =
    Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, grown)) / PIXELS_PER_RADIUS;
  return focus ? radius + FOCUS_BUMP : radius;
}

/**
 * How much the dots of a fitted drawing shrink. Obsidian zooms out to fit a
 * large graph and its dots shrink with the zoom; here the fit does not count
 * as zooming, so the crowd does.
 */
export function crowdedScale(count: number): number {
  return count > UNCROWDED ? Math.cbrt(UNCROWDED / count) : 1;
}

/** Links of each dot: a note's link to itself is no line, and counts two. */
export function degreeByNode(
  edges: readonly { source: string; target: string }[],
  nodes: readonly { id: string; selfLinked?: boolean }[] = [],
): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const edge of edges) {
    addLink(degrees, edge.source);
    if (edge.target !== edge.source) {
      addLink(degrees, edge.target);
    }
  }
  for (const node of nodes) {
    if (node.selfLinked) {
      addLink(degrees, node.id);
      addLink(degrees, node.id);
    }
  }
  return degrees;
}

/** A hair thicker when the same pair is linked many times, still about 1px. */
export function edgeThickness(count: number): number {
  if (!(count > 1)) {
    return EDGE_THICKNESS;
  }
  const grown = EDGE_THICKNESS + Math.log2(count) * 0.12;
  return Math.min(EDGE_THICKNESS_MAX, grown);
}

/** Whether the pointer stayed put from press to release, in CSS pixels. */
export function isClick(
  press: { x: number; y: number },
  release: { x: number; y: number },
): boolean {
  return Math.hypot(release.x - press.x, release.y - press.y) < CLICK_SLOP;
}

/**
 * Whether a release ends a drag. A touch event has no place of its own: Sigma
 * has already measured how far its tap went.
 */
export function isDrag(
  press: { x: number; y: number } | undefined,
  release: { clientX?: number; clientY?: number },
): boolean {
  const { clientX, clientY } = release;
  if (!press || clientX === undefined || clientY === undefined) {
    return false;
  }
  return !isClick(press, { x: clientX, y: clientY });
}

export function keptNodeIds(
  hovered: string,
  neighborIds: readonly string[],
): ReadonlySet<string> {
  const kept = new Set<string>();
  kept.add(hovered);
  for (const id of neighborIds) {
    kept.add(id);
  }
  return kept;
}

/** A long title is cut to the character budget and an ellipsis, unless `full`. */
export function shortenLabel(label: string, full: boolean): string {
  if (full) {
    return label;
  }
  const chars = Array.from(label);
  if (chars.length <= LABEL_CHAR_LIMIT) {
    return label;
  }
  const head = chars.slice(0, LABEL_CHAR_LIMIT - 1).join("");
  return `${head}…`;
}

export function showsEveryLabel(nodeCount: number): boolean {
  if (!Number.isFinite(nodeCount)) {
    return false;
  }
  return nodeCount > 0 && nodeCount <= READABLE_NODE_COUNT;
}

/**
 * Whether the rest of the drawing fades behind the highlight. Past a few
 * thousand dots, restyling each one would stall every move of the pointer.
 */
export function fadesRest(nodeCount: number): boolean {
  return nodeCount <= FADE_UP_TO;
}

export function nodeLook(node: NodeRef, hover: HoverRef): NodeLook {
  const readable = showsEveryLabel(hover.nodeCount);
  const isUntouched = !fadesRest(hover.nodeCount) && node.id !== hover.id;
  if (hover.id === undefined || isUntouched) {
    return idleNode(node.focus, readable);
  }
  if (hover.kept.has(node.id)) {
    return keptNode(node, hover.id, readable);
  }
  return dimmedNode(node, hover.id);
}

export function edgeLook(
  edge: EdgeRef,
  hover: HoverRef,
  theme: GraphTheme,
): EdgeLook {
  const fades = fadesRest(hover.nodeCount);
  // A large drawing lights only the lines of the hovered dot.
  const isLit = fades
    ? edgeKept(edge, hover.kept)
    : edge.source === hover.id || edge.target === hover.id;
  if (hover.id !== undefined && isLit) {
    return { color: theme.accent, opacity: 1, zIndex: 1 };
  }
  const opacity = hover.id === undefined || !fades ? 1 : DIM_OPACITY;
  return { color: theme.edge, opacity, zIndex: 0 };
}

/** Label colour and font come from the theme. Hover does not paint a white card. */
export function nodeStyle(theme: GraphTheme) {
  return {
    x: { attribute: "x" },
    y: { attribute: "y" },
    size: { attribute: "size", defaultValue: NODE_RADIUS_MIN },
    color: { attribute: "color", defaultValue: "#8a8a8a" },
    opacity: { attribute: "opacity", defaultValue: 1 },
    label: { attribute: "label" },
    labelColor: theme.label,
    labelFont: theme.font,
    labelSize: LABEL_SIZE,
    // Centred under the dot. The default "right" runs titles off a side bar.
    labelPosition: "below" as const,
    cursor: "pointer",
    labelCursor: "pointer",
    // The ring round the hovered dot: a backdrop that is only its border.
    backdropVisibility: {
      whenState: "isHovered" as const,
      then: "visible" as const,
      else: "hidden" as const,
    },
    backdropArea: "node" as const,
    backdropColor: NO_PAINT,
    backdropShadowColor: NO_PAINT,
    backdropShadowBlur: 0,
    backdropBorderColor: theme.accent,
    backdropBorderWidth: RING_WIDTH,
    backdropPadding: RING_PADDING,
    depth: {
      whenState: "isHovered" as const,
      then: "topNodes" as const,
      else: "nodes" as const,
    },
    labelVisibility: {
      whenState: "isHovered" as const,
      then: "visible" as const,
      else: { attribute: "labelVisibility", defaultValue: "auto" as const },
    },
    visibility: {
      whenState: "isHidden" as const,
      then: "hidden" as const,
      else: "visible" as const,
    },
  };
}

export function themeFromCss(input: ThemeInput): GraphTheme {
  const label = paint(input.foreground, FALLBACK_LABEL);
  return {
    label,
    accent: paint(input.accent, FALLBACK_ACCENT),
    font: input.font.trim() || FALLBACK_FONT,
    edge: edgeColor(input.border, label),
    missing: withAlpha(paint(input.faint ?? "", label), MISSING_ALPHA),
  };
}

export function withAlpha(color: string, alpha: number): string {
  const rgb = parseRgb(color);
  if (!rgb) {
    return color;
  }
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function linkCount(degree: number): number {
  if (!Number.isFinite(degree) || degree <= 0) {
    return 0;
  }
  return degree;
}

function addLink(degrees: Map<string, number>, id: string): void {
  degrees.set(id, (degrees.get(id) ?? 0) + 1);
}

function idleNode(focus: boolean, readable: boolean): NodeLook {
  return {
    opacity: 1,
    labelVisibility: focus || readable ? "visible" : "auto",
    zIndex: focus ? 1 : 0,
  };
}

function keptNode(
  node: NodeRef,
  hoveredId: string,
  readable: boolean,
): NodeLook {
  const named = forcedLabel(node, hoveredId) || readable;
  return {
    opacity: 1,
    labelVisibility: named ? "visible" : "auto",
    zIndex: 2,
  };
}

function dimmedNode(node: NodeRef, hoveredId: string): NodeLook {
  return {
    opacity: DIM_OPACITY,
    labelVisibility: forcedLabel(node, hoveredId) ? "visible" : "hidden",
    zIndex: 0,
  };
}

function forcedLabel(node: NodeRef, hoveredId: string): boolean {
  return node.focus || node.id === hoveredId;
}

function edgeKept(edge: EdgeRef, kept: ReadonlySet<string>): boolean {
  return kept.has(edge.source) && kept.has(edge.target);
}

function edgeColor(border: string, label: string): string {
  const trimmed = border.trim();
  if (trimmed && trimmed.toLowerCase() !== "transparent") {
    return withAlpha(trimmed, BORDER_EDGE_ALPHA);
  }
  return withAlpha(label, TEXT_EDGE_ALPHA);
}

function paint(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "transparent") {
    return fallback;
  }
  return trimmed;
}

function parseRgb(
  color: string,
): { r: number; g: number; b: number } | undefined {
  // Eight digits carry an alpha of their own, which the caller replaces.
  const hex = /^#([\da-f]{3}|[\da-f]{6})(?:[\da-f]{2})?$/i.exec(color.trim());
  if (hex?.[1]) {
    return hexRgb(hex[1]);
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(color.trim());
  if (!rgb) {
    return undefined;
  }
  return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
}

function hexRgb(hex: string): { r: number; g: number; b: number } {
  const full = hex.length === 3 ? doubleHex(hex) : hex;
  const value = Number.parseInt(full, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function doubleHex(hex: string): string {
  const first = hex[0];
  const second = hex[1];
  const third = hex[2];
  if (first === undefined || second === undefined || third === undefined) {
    return hex;
  }
  return `${first}${first}${second}${second}${third}${third}`;
}
