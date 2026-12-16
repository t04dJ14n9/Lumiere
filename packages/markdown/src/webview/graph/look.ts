import type Graph from "graphology";
import type Sigma from "sigma";
import {
  LABEL_SETTINGS,
  edgeLook,
  keptNodeIds,
  nodeLook,
  nodeStyle,
  themeFromCss,
  type GraphTheme,
  type HoverRef,
} from "./style";

/** The slice of the canvas the pointer highlight needs. */
export interface HoverHost {
  graph: Graph;
  renderer: Sigma;
  hover: HoverRef;
}

export function sigmaOptions(graph: Graph, theme: GraphTheme, hover: HoverRef) {
  return {
    settings: {
      // v3 sized nodes/edges in screen pixels; v4 defaults to "positions".
      itemSizesReference: "screen" as const,
      // The default floor is 1.7px, which turns a quiet edge into a stroke.
      minEdgeThickness: 1,
      ...LABEL_SETTINGS,
    },
    // No arrow primitives: the graph stays directed, the stroke is a plain line.
    styles: {
      nodes: nodeStyle(theme),
      stage: { background: "transparent" },
    },
    nodeReducer: (key: string, _data: unknown, attrs: { focus?: unknown }) =>
      nodeLook({ id: key, focus: attrs.focus === true }, hover),
    edgeReducer: (key: string) => reduceEdge(key, graph, hover, theme),
  };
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
  });
}

export function bindHover(host: HoverHost): void {
  host.renderer.on("enterNode", ({ node }) => hoverNode(host, node));
  host.renderer.on("leaveNode", () => leaveHover(host));
}

export function retargetHover(host: HoverHost): void {
  const id = host.hover.id;
  if (!id || !host.graph.hasNode(id)) {
    host.hover.id = undefined;
    host.hover.kept = new Set();
    return;
  }
  host.hover.kept = keptNodeIds(id, host.graph.neighbors(id));
}

function reduceEdge(
  key: string,
  graph: Graph,
  hover: HoverRef,
  theme: GraphTheme,
) {
  return edgeLook(
    { source: graph.source(key), target: graph.target(key) },
    hover,
    theme,
  );
}

function hoverNode(host: HoverHost, node: string): void {
  if (!host.graph.hasNode(node)) {
    return;
  }
  host.hover.id = node;
  host.hover.kept = keptNodeIds(node, host.graph.neighbors(node));
  host.renderer.refresh({ skipIndexation: true });
}

function leaveHover(host: HoverHost): void {
  host.hover.id = undefined;
  host.hover.kept = new Set();
  host.renderer.refresh({ skipIndexation: true });
}
