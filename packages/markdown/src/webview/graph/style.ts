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
}

export interface ThemeInput {
  foreground: string;
  border: string;
  accent: string;
  font: string;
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

const NODE_RADIUS_MIN = 3;
const NODE_RADIUS_MAX = 8;
const RADIUS_GAIN = 0.7;
const FOCUS_BUMP = 2;
const LABEL_SIZE = 12;
const EDGE_THICKNESS = 1;
const EDGE_THICKNESS_MAX = 1.6;
const DIM_OPACITY = 0.18;
const BORDER_EDGE_ALPHA = 0.55;
const TEXT_EDGE_ALPHA = 0.28;
const FALLBACK_LABEL = "#c8c8c8";
const FALLBACK_ACCENT = "#a882ff";
const FALLBACK_FONT = "sans-serif";

export function nodeRadius(degree: number, focus: boolean): number {
  const grown = NODE_RADIUS_MIN + Math.sqrt(linkCount(degree)) * RADIUS_GAIN;
  const clamped = Math.min(NODE_RADIUS_MAX, Math.max(NODE_RADIUS_MIN, grown));
  if (!focus) {
    return clamped;
  }
  return Math.min(NODE_RADIUS_MAX + FOCUS_BUMP, clamped + FOCUS_BUMP);
}

export function degreeByNode(
  edges: readonly { source: string; target: string }[],
): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const edge of edges) {
    addLink(degrees, edge.source);
    if (edge.target !== edge.source) {
      addLink(degrees, edge.target);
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

/** How many labels Sigma keeps per grid cell at this camera ratio. */
export function labelsPerCell(cameraRatio: number): number {
  const ratio = cameraRatio > 0 ? cameraRatio : 1;
  const density = LABEL_SETTINGS.labelDensity / (ratio * ratio);
  return Math.ceil(density);
}

/** Screen size Sigma compares with `labelRenderedSizeThreshold` (screen mode). */
export function renderedNodeSize(size: number, cameraRatio: number): number {
  const ratio = cameraRatio > 0 ? cameraRatio : 1;
  return size / Math.sqrt(ratio);
}

export function labelPassesSizeGate(
  renderedSize: number,
  forced: boolean,
): boolean {
  if (forced) {
    return true;
  }
  return renderedSize >= LABEL_SETTINGS.labelRenderedSizeThreshold;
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

export function nodeLook(node: NodeRef, hover: HoverRef): NodeLook {
  const readable = showsEveryLabel(hover.nodeCount);
  if (hover.id === undefined) {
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
  if (hover.id !== undefined && edgeKept(edge, hover.kept)) {
    return { color: theme.accent, opacity: 1, zIndex: 1 };
  }
  const opacity = hover.id === undefined ? 1 : DIM_OPACITY;
  return { color: theme.edge, opacity, zIndex: 0 };
}

/** Label colour and font come from the theme. Hover does not paint a white card. */
export function nodeStyle(theme: GraphTheme) {
  return {
    x: { attribute: "x" },
    y: { attribute: "y" },
    size: { attribute: "size", defaultValue: NODE_RADIUS_MIN },
    color: { attribute: "color", defaultValue: "#8a8a8a" },
    label: { attribute: "label" },
    labelColor: theme.label,
    labelFont: theme.font,
    labelSize: LABEL_SIZE,
    // Centred under the dot. The default "right" runs titles off a side bar.
    labelPosition: "below" as const,
    cursor: "pointer",
    labelCursor: "pointer",
    backdropVisibility: "hidden" as const,
    depth: {
      whenState: "isHovered" as const,
      then: "topNodes" as const,
      else: "nodes" as const,
    },
    labelVisibility: {
      whenState: "isHovered" as const,
      then: "visible" as const,
      else: "auto" as const,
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
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color.trim());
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
