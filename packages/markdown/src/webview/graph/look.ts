/**
 * The theme and Sigma wiring. What a dot or line looks like is written into
 * its attributes: a Sigma reducer would make it restyle every one of them on
 * each step of the layout.
 */
import type Graph from "graphology";
import type Sigma from "sigma";
import type { DrawingNode } from "../../plugins/graph/columns";
import {
  LABEL_SETTINGS,
  STAGE_PADDING,
  stagePaddingFor,
  edgeLook,
  fadesRest,
  keptNodeIds,
  nodeLook,
  nodeStyle,
  shortenLabel,
  themeFromCss,
  type GraphTheme,
  type HoverRef,
} from "./style";

/** The slice of the canvas the pointer highlight needs. */
export interface HoverHost {
  graph: Graph;
  renderer: Sigma;
  hover: HoverRef;
  theme: GraphTheme;
}

export function sigmaOptions(theme: GraphTheme) {
  return {
    settings: {
      // v3 sized nodes/edges in screen pixels; v4 defaults to "positions".
      itemSizesReference: "screen" as const,
      // Sigma would drop a click after three pointer moves, however small, and
      // take a flick of one: the canvas judges by distance instead (`isDrag`).
      draggedEventsTolerance: Number.MAX_SAFE_INTEGER,
      // The default floor is 1.7px, which turns a quiet edge into a stroke.
      minEdgeThickness: 1,
      // Fit the dots, not every title. Titles are centred and truncated; the
      // inset stops an edge dot from sitting on the pane border.
      stagePadding: STAGE_PADDING,
      autoRescaleContent: "nodes" as const,
      ...LABEL_SETTINGS,
    },
    // No arrow primitives: the graph stays directed, the stroke is a plain line.
    styles: {
      nodes: nodeStyle(theme),
      edges: {
        color: { attribute: "color" },
        size: { attribute: "size" },
        opacity: { attribute: "opacity" },
      },
      stage: { background: "transparent" },
    },
  };
}

/** A dot's attributes under the current highlight. */
export function dotLook(
  dot: { id: string; title: string; focus: boolean; baseColor: string },
  hover: HoverRef,
  theme: GraphTheme,
) {
  const { opacity, labelVisibility } = nodeLook(dot, hover);
  const hovered = dot.id === hover.id;
  // Nothing fades in a very large drawing: the neighbours take the accent too.
  const isLinked = !fadesRest(hover.nodeCount) && hover.kept.has(dot.id);
  return {
    opacity,
    labelVisibility,
    label: shortenLabel(dot.title, hovered),
    color: hovered || isLinked ? theme.accent : dot.baseColor,
  };
}

/** What a new dot carries besides its place and size. */
export function dotAttributes(
  node: DrawingNode,
  hover: HoverRef,
  theme: GraphTheme,
) {
  const dot = {
    title: node.indexing ? `? ${node.title}` : node.title,
    focus: node.focus === true,
    baseColor: node.missing ? theme.missing : node.color,
  };
  return { ...dot, ...dotLook({ id: node.id, ...dot }, hover, theme) };
}

/** The highlight the pointer has moved off. */
type Highlight = Pick<HoverRef, "id" | "kept">;

/**
 * Restyle for the highlight, which has moved off `left`. Every dot and line
 * changes, one graph event for each kind, unless the drawing is too large to
 * fade: then only the two highlights' dots and the hovered dots' lines.
 */
export function paintHover(host: HoverHost, left?: Highlight): void {
  const { graph, hover, theme } = host;
  if (!fadesRest(hover.nodeCount)) {
    paintAround(host, new Set([...(left?.kept ?? []), ...hover.kept]), [
      left?.id,
      hover.id,
    ]);
    return;
  }
  graph.updateEachNodeAttributes(
    (id, attributes) => {
      const { title, focus, baseColor } = attributes as {
        title: string;
        focus: boolean;
        baseColor: string;
      };
      const dot = { id, title, focus, baseColor };
      return Object.assign(attributes, dotLook(dot, hover, theme));
    },
    { attributes: ["opacity", "labelVisibility", "label", "color"] },
  );
  graph.updateEachEdgeAttributes(
    (_key, attributes, source, target) => {
      const { color, opacity } = edgeLook({ source, target }, hover, theme);
      attributes.color = color;
      attributes.opacity = opacity;
      return attributes;
    },
    { attributes: ["color", "opacity"] },
  );
}

/**
 * Repaint some dots, and the lines of `ends`, in place. Changed through graph
 * events, the renderer would index the whole drawing again on every move.
 */
function paintAround(
  { graph, renderer, hover, theme }: HoverHost,
  dots: ReadonlySet<string>,
  ends: readonly (string | undefined)[],
): void {
  const nodes = [...dots].filter((id) => graph.hasNode(id));
  const edges = ends.flatMap((id) =>
    id !== undefined && graph.hasNode(id) ? graph.edges(id) : [],
  );
  for (const id of nodes) {
    const attributes = graph.getNodeAttributes(id) as {
      title: string;
      focus: boolean;
      baseColor: string;
    };
    const { title, focus, baseColor } = attributes;
    const dot = { id, title, focus, baseColor };
    Object.assign(attributes, dotLook(dot, hover, theme));
  }
  for (const key of edges) {
    const [source, target] = graph.extremities(key);
    const { color, opacity } = edgeLook({ source, target }, hover, theme);
    Object.assign(graph.getEdgeAttributes(key), { color, opacity });
  }
  renderer.refresh({
    partialGraph: { nodes, edges },
    skipIndexation: true,
    schedule: true,
  });
}

/** Read once at mount. Later frames reuse the colours; the theme does not animate. */
export function readTheme(container: HTMLElement): GraphTheme {
  const view = container.ownerDocument.defaultView;
  if (!view) {
    return themeFromCss({ foreground: "", border: "", accent: "", font: "" });
  }
  const style = view.getComputedStyle(container);
  return themeFromCss({
    foreground: style.getPropertyValue("--vscode-foreground"),
    border: style.getPropertyValue("--vscode-editorWidget-border"),
    accent: style.getPropertyValue("--vscode-textLink-foreground"),
    font: style.getPropertyValue("--vscode-font-family"),
    faint: style.getPropertyValue("--vscode-descriptionForeground"),
  });
}

export function bindHover(host: HoverHost): void {
  host.renderer.on("enterNode", ({ node }) => hoverNode(host, node));
  host.renderer.on("leaveNode", () => leaveHover(host));
}

/** Keep the highlight on its dot through a new drawing, if the dot is still there. */
export function retargetHover(
  host: HoverHost,
  nodes: readonly { id: string }[],
  edges: readonly { source: string; target: string }[],
): void {
  const id = nodes.find((node) => node.id === host.hover.id)?.id;
  host.hover.id = id;
  if (id === undefined) {
    host.hover.kept = new Set();
    return;
  }
  const neighbours: string[] = [];
  for (const { source, target } of edges) {
    if (source === id) {
      neighbours.push(target);
    } else if (target === id) {
      neighbours.push(source);
    }
  }
  host.hover.kept = keptNodeIds(id, neighbours);
}

function hoverNode(host: HoverHost, node: string): void {
  if (!host.graph.hasNode(node)) {
    return;
  }
  const left = { id: host.hover.id, kept: host.hover.kept };
  host.hover.id = node;
  host.hover.kept = keptNodeIds(node, host.graph.neighbors(node));
  paintHover(host, left);
}

function leaveHover(host: HoverHost): void {
  const left = { id: host.hover.id, kept: host.hover.kept };
  host.hover.id = undefined;
  host.hover.kept = new Set();
  paintHover(host, left);
}

/** Keeps the stage inset in step with the pane's size. */
export function bindStagePadding(renderer: Sigma): void {
  const fit = () => {
    const { width, height } = renderer.getDimensions();
    const padding = stagePaddingFor(width, height);
    if (renderer.getSetting("stagePadding") !== padding) {
      renderer.setSetting("stagePadding", padding);
    }
  };
  renderer.on("resize", fit);
  fit();
}
