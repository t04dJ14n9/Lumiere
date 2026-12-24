import Graph from "graphology";
import Sigma from "sigma";
import {
  bindHover,
  bindStagePadding,
  dotAttributes,
  readTheme,
  retargetHover,
  sigmaOptions,
} from "./look";
import {
  crowdedScale,
  degreeByNode,
  edgeLook,
  edgeThickness,
  isDrag,
  nodeRadius,
  type GraphTheme,
  type HoverRef,
} from "./style";
import type {
  DrawingEdge as CanvasEdge,
  DrawingNode as CanvasNode,
} from "../../plugins/graph/columns";
import { placeForLayout } from "./placement";
import { layoutRun, type LayoutRun } from "./layout-run";

export type { CanvasEdge, CanvasNode };

export interface GraphCamera {
  x: number;
  y: number;
  angle: number;
  ratio: number;
}

export interface GraphCanvas {
  /**
   * Draw these dots. With `keepView` the drawing stays where it is on screen,
   * instead of being fitted to the pane again.
   */
  apply(
    nodes: readonly CanvasNode[],
    edges: readonly CanvasEdge[],
    saved: ReadonlyMap<string, { x: number; y: number }>,
    options?: { keepView?: boolean },
  ): { needsRelayout: boolean };
  relayout(): void;
  stop(): void;
  /** Hears that a layout run starts (true) or has used its budget (false). */
  onLayout(listener: (running: boolean) => void): void;
  restoreCamera(state: GraphCamera | undefined): void;
  camera(): GraphCamera;
  /** A click on a dot; `newTab` for Ctrl, Cmd or middle click. */
  onOpen(listener: (nodeId: string, newTab: boolean) => void): void;
  onCamera(listener: (state: GraphCamera) => void): void;
  positions(): Map<string, { x: number; y: number }>;
  destroy(): void;
}

interface CanvasModel {
  graph: Graph;
  renderer: Sigma;
  positions: Map<string, { x: number; y: number }>;
  previous: Set<string>;
  layout: LayoutRun;
  layoutListener: (running: boolean) => void;
  isLayingOut: boolean;
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  theme: GraphTheme;
  hover: HoverRef;
}

/** Sigma drawing. Layout runs in a worker and stops when the snapshot is replaced. */
export function mountCanvas(
  container: HTMLElement,
  workerUrl: string | undefined,
): GraphCanvas {
  const graph = new Graph({ type: "directed", multi: false });
  const theme = readTheme(container);
  const hover: HoverRef = { id: undefined, kept: new Set(), nodeCount: 0 };
  const model: CanvasModel = {
    graph,
    renderer: new Sigma(graph, container, sigmaOptions(theme)),
    positions: new Map(),
    previous: new Set(),
    layout: layoutRun(workerUrl, {
      moved: (positions) => applyPositions(model, positions),
      settled: () => {
        model.isLayingOut = false;
        model.layoutListener(false);
      },
    }),
    isLayingOut: false,
    layoutListener: () => {},
    nodes: [],
    edges: [],
    theme,
    hover,
  };
  bindHover(model);
  bindStagePadding(model.renderer);
  return bindCanvas(model, container);
}

/**
 * Sigma clicks with the left button only: a middle click is the dot under the
 * pointer. Neither opens anything after a drag.
 */
function bindOpen(
  model: CanvasModel,
  container: HTMLElement,
  listener: (nodeId: string, newTab: boolean) => void,
): void {
  let press: { x: number; y: number } | undefined;
  // Captured, so nothing on the way to the canvas can keep the press from us.
  container.addEventListener(
    "pointerdown",
    (event) => {
      press = { x: event.clientX, y: event.clientY };
    },
    true,
  );
  model.renderer.on("clickNode", ({ node, event }) => {
    const original = event.original as MouseEvent;
    if (!isDrag(press, original)) {
      listener(node, original.ctrlKey || original.metaKey);
    }
  });
  container.addEventListener("auxclick", (event) => {
    const isMiddleClick = event.button === 1 && !isDrag(press, event);
    if (isMiddleClick && model.hover.id !== undefined) {
      listener(model.hover.id, true);
    }
  });
}

function bindCanvas(model: CanvasModel, container: HTMLElement): GraphCanvas {
  return {
    apply: (nodes, edges, saved, options) => {
      placeView(model, nodes, options?.keepView === true);
      return applySnapshot(model, nodes, edges, saved);
    },
    relayout: () => startLayout(model),
    stop: () => {
      model.isLayingOut = false;
      model.layout.stop();
    },
    onLayout(listener) {
      model.layoutListener = listener;
    },
    restoreCamera(state) {
      if (state) {
        model.renderer.getCamera().setState(state);
      }
    },
    camera: () => readCamera(model),
    onOpen: (listener) => bindOpen(model, container, listener),
    onCamera(listener) {
      model.renderer
        .getCamera()
        .on("updated", () => listener(readCamera(model)));
    },
    positions: () => model.positions,
    destroy() {
      model.layout.stop();
      model.renderer.kill();
    },
  };
}

/**
 * The fitted box is what places the dots on screen: holding it holds them.
 * Not through a drawing that is mostly new (the first notes of a vault, say),
 * which the old box need not contain at all.
 */
function placeView(
  { renderer, previous }: CanvasModel,
  nodes: readonly CanvasNode[],
  isHeld: boolean,
): void {
  const isSameDrawing = shiftCount(previous, nodes) * 3 < previous.size;
  renderer.setCustomBBox(
    isHeld && isSameDrawing
      ? (renderer.getCustomBBox() ?? renderer.getBBox())
      : null,
  );
}

function applySnapshot(
  model: CanvasModel,
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  saved: ReadonlyMap<string, { x: number; y: number }>,
): { needsRelayout: boolean } {
  model.nodes = nodes;
  model.edges = edges;
  const shift =
    model.previous.size === 0 ? 0 : shiftCount(model.previous, nodes);
  const first =
    model.previous.size === 0 && nodes.length > 0 && saved.size === 0;
  model.layout.stop();
  placeForLayout(nodes, edges, saved, model.positions);
  // Set before the dots are added: each is styled for the finished drawing.
  model.hover.nodeCount = nodes.length;
  retargetHover(model, nodes, edges);
  replaceGraph(model, nodes, edges);
  model.previous = new Set(nodes.map((node) => node.id));
  // A layout the new drawing interrupted goes on with it.
  if (first || model.isLayingOut) {
    startLayout(model);
  }
  return { needsRelayout: shift > 40 };
}

function startLayout(model: CanvasModel): void {
  model.isLayingOut = model.nodes.length > 0;
  if (!model.isLayingOut) {
    model.layout.stop();
    return;
  }
  // A new layout is fitted to the pane.
  model.renderer.setCustomBBox(null);
  const places = new Map(model.nodes.map((node, place) => [node.id, place]));
  const positions = new Float32Array(2 * model.nodes.length);
  model.nodes.forEach((node, place) => {
    const point = model.positions.get(node.id);
    positions[2 * place] = point?.x ?? 0;
    positions[2 * place + 1] = point?.y ?? 0;
  });
  const edges = new Uint32Array(
    model.edges.flatMap((edge) => {
      const source = places.get(edge.source);
      const target = places.get(edge.target);
      return source === undefined || target === undefined
        ? []
        : [source, target];
    }),
  );
  model.layoutListener(true);
  model.layout.start({ type: "start", positions, edges });
}

function readCamera(model: CanvasModel): GraphCamera {
  const state = model.renderer.getCamera().getState();
  return { x: state.x, y: state.y, angle: state.angle, ratio: state.ratio };
}

function replaceGraph(
  { graph, positions, hover, theme }: CanvasModel,
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): void {
  const degrees = degreeByNode(edges, nodes);
  const scale = crowdedScale(nodes.length);
  graph.clear();
  for (const node of nodes) {
    const point = positions.get(node.id);
    if (!point) {
      continue;
    }
    graph.addNode(node.id, {
      x: point.x,
      y: point.y,
      size: scale * nodeRadius(degrees.get(node.id) ?? 0, node.focus === true),
      ...dotAttributes(node, hover, theme),
    });
  }
  for (const edge of edges) {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) {
      continue;
    }
    const { color, opacity } = edgeLook(edge, hover, theme);
    graph.addDirectedEdge(edge.source, edge.target, {
      size: edgeThickness(edge.count),
      color,
      opacity,
    });
  }
}

/** All dots in one graph event: one per dot redraws thousands of times. */
function applyPositions(model: CanvasModel, incoming: Float32Array): void {
  if (incoming.length !== 2 * model.graph.order) {
    return;
  }
  let at = 0;
  model.graph.updateEachNodeAttributes(
    (id, attributes) => {
      const x = incoming[at]!;
      const y = incoming[at + 1]!;
      at += 2;
      model.positions.set(id, { x, y });
      attributes.x = x;
      attributes.y = y;
      return attributes;
    },
    { attributes: ["x", "y"] },
  );
}

function shiftCount(
  previous: Set<string>,
  nodes: readonly CanvasNode[],
): number {
  const next = new Set(nodes.map((node) => node.id));
  let count = 0;
  for (const id of previous) {
    if (!next.has(id)) {
      count += 1;
    }
  }
  for (const id of next) {
    if (!previous.has(id)) {
      count += 1;
    }
  }
  return count;
}
