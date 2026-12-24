import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationNodeDatum,
} from "d3-force";
import { LINK_DISTANCE } from "./placement";

export interface LayoutPoint {
  id: string;
  x: number;
  y: number;
}

export interface LayoutEdge {
  source: string;
  target: string;
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  x: number;
  y: number;
}

/** Typed arrays: an object per note costs more than the layout at 10,000. */
export interface StartMessage {
  type: "start";
  /** x and y of each note in turn. */
  positions: Float32Array;
  /** The two ends of each line, by place. */
  edges: Uint32Array;
}

interface WorkerHost {
  onmessage:
    ((event: MessageEvent<StartMessage | { type: "stop" }>) => void) | null;
  postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
}

/** Constant, so a hub's many leaves are not given a weaker spring than a bridge. */
const LINK_STRENGTH = 0.8;
const CHARGE = -40;
/** Past this a small drawing's notes do not repel, so a leaf feels its hub and siblings. */
const CHARGE_REACH = 220;
/** Small next to the link length: a floor that stops notes landing on each other. */
const NODE_RADIUS = 10;
const COLLIDE_ITERATIONS = 2;
/** Gentle pull toward the origin, so the neighbourhood stays one round cloud. */
const GRAVITY = 0.05;
const ALPHA_MIN = 0.015;
const VELOCITY_DECAY = 0.35;
const MIN_TICKS = 90;
const MAX_TICKS = 340;
const TICKS_PER_NODE = 1.15;
/**
 * Past this a tick takes tens of milliseconds: fewer of them, coarser
 * repulsion, no collision pass, and fewer positions sent to the page.
 */
const LARGE = 2000;
const LARGE_TICKS = 100;
/** Barnes-Hut's accuracy: a higher value takes farther cells as one. */
const LARGE_THETA = 1.6;
const LARGE_POST_MS = 150;

let scope: WorkerHost | undefined;
let generation = 0;

boot();

function boot(): void {
  if (!isDedicatedWorker()) {
    return;
  }
  scope = globalThis as unknown as WorkerHost;
  scope.onmessage = (event) => {
    const message = event.data;
    generation += 1;
    if (!message || message.type === "stop") {
      return;
    }
    run(message, generation);
  };
}

function isDedicatedWorker(): boolean {
  // Unit tests import the step in Node. Only a dedicated worker should listen.
  // Read off the global: the worker lib is not in every tsconfig.
  const marker = (globalThis as { DedicatedWorkerGlobalScope?: unknown })
    .DedicatedWorkerGlobalScope;
  if (typeof marker !== "function") {
    return false;
  }
  return globalThis instanceof (marker as new () => object);
}

/**
 * How many cooled ticks this drawing gets. A handful of notes are already a
 * ring; a few hundred need longer, and a vault does not run without a cap.
 */
export function tickBudget(count: number): number {
  if (count > LARGE) {
    return LARGE_TICKS;
  }
  const scaled = 50 + Math.round(count * TICKS_PER_NODE);
  if (scaled < MIN_TICKS) {
    return MIN_TICKS;
  }
  if (scaled > MAX_TICKS) {
    return MAX_TICKS;
  }
  return scaled;
}

function run({ positions, edges }: StartMessage, token: number): void {
  const count = positions.length / 2;
  const points = Array.from({ length: count }, (_, place) => ({
    id: String(place),
    x: positions[2 * place]!,
    y: positions[2 * place + 1]!,
  }));
  const lines: LayoutEdge[] = [];
  for (let at = 0; at + 1 < edges.length; at += 2) {
    lines.push({ source: String(edges[at]), target: String(edges[at + 1]) });
  }
  const sim = createSimulation(points, lines);
  if (!sim) {
    finish(token);
    return;
  }
  tickInBatches(sim, count, token);
}

function ticksPerTurn(count: number): number {
  if (count > LARGE) {
    return 1;
  }
  return count > 500 ? 8 : 20;
}

/** Between batches the worker hears a stop, and the page gets to draw. */
function tickInBatches(
  sim: Simulation<SimNode, undefined>,
  count: number,
  token: number,
): void {
  const budget = tickBudget(count);
  const batch = ticksPerTurn(count);
  const interval = count > LARGE ? LARGE_POST_MS : 0;
  let step = 0;
  let sent = 0;
  const turn = () => {
    if (token !== generation) {
      return;
    }
    const ticks = Math.min(batch, budget - step);
    sim.tick(ticks);
    step += ticks;
    const done = step >= budget;
    if (done || performance.now() - sent >= interval) {
      post(sim.nodes());
      sent = performance.now();
    }
    if (done) {
      finish(token);
      return;
    }
    setTimeout(turn, 0);
  };
  turn();
}

function finish(token: number): void {
  if (token !== generation) {
    return;
  }
  scope?.postMessage({ type: "done" });
}

function post(nodes: readonly SimNode[]): void {
  const positions = new Float32Array(2 * nodes.length);
  nodes.forEach((node, place) => {
    positions[2 * place] = node.x;
    positions[2 * place + 1] = node.y;
  });
  scope?.postMessage({ type: "positions", positions }, [positions.buffer]);
}

function createSimulation(
  points: readonly LayoutPoint[],
  edges: readonly LayoutEdge[],
): Simulation<SimNode, undefined> | undefined {
  if (points.length === 0) {
    return undefined;
  }
  const nodes = copyNodes(points);
  pinSeededOrigin(nodes);
  const ticks = tickBudget(nodes.length);
  // d3 starts a timer in the constructor. Stop it: this worker ticks by hand
  // so a newer start, or a stop, is seen between batches.
  const sim = forceSimulation(nodes)
    .stop()
    .alpha(1)
    .alphaMin(ALPHA_MIN)
    .alphaDecay(1 - Math.pow(ALPHA_MIN, 1 / ticks))
    .velocityDecay(VELOCITY_DECAY);
  attachForces(sim, linksBetween(edges, nodes));
  return sim;
}

function attachForces(
  sim: Simulation<SimNode, undefined>,
  links: LayoutEdge[],
): void {
  const large = sim.nodes().length > LARGE;
  sim
    .force("link", linkForce(links))
    .force("charge", chargeForce(large))
    .force("collide", large ? null : collideForce())
    .force("center", forceCenter(0, 0))
    .force("x", forceX(0).strength(GRAVITY))
    .force("y", forceY(0).strength(GRAVITY));
}

function linkForce(links: LayoutEdge[]) {
  return forceLink<SimNode, LayoutEdge>(links)
    .id((node) => node.id)
    .distance(LINK_DISTANCE)
    .strength(LINK_STRENGTH);
}

/**
 * A large drawing takes coarse cells, and then no reach: a cell dropped by
 * where its centre lies leaves arcs of that radius in the drawing.
 */
function chargeForce(large: boolean) {
  return forceManyBody<SimNode>()
    .strength(CHARGE)
    .distanceMax(large ? Infinity : CHARGE_REACH)
    .distanceMin(1)
    .theta(large ? LARGE_THETA : 0.9);
}

function collideForce() {
  return forceCollide<SimNode>()
    .radius(NODE_RADIUS)
    .iterations(COLLIDE_ITERATIONS)
    .strength(0.9);
}

function copyNodes(points: readonly LayoutPoint[]): SimNode[] {
  return points.map((point) => ({
    id: point.id,
    x: point.x,
    y: point.y,
    vx: 0,
    vy: 0,
  }));
}

/**
 * The open note is seeded at the origin. Holding that one note there keeps
 * the neighbourhood around it. A vault drawing has no such note.
 */
function pinSeededOrigin(nodes: SimNode[]): void {
  const origin = nodes.filter((node) => node.x === 0 && node.y === 0);
  const focus = origin.length === 1 ? origin[0] : undefined;
  if (!focus) {
    return;
  }
  focus.fx = 0;
  focus.fy = 0;
}

function linksBetween(
  edges: readonly LayoutEdge[],
  nodes: readonly SimNode[],
): LayoutEdge[] {
  const ids = new Set(nodes.map((node) => node.id));
  const links: LayoutEdge[] = [];
  for (const edge of edges) {
    if (!joins(edge, ids)) {
      continue;
    }
    links.push({ source: edge.source, target: edge.target });
  }
  return links;
}

function joins(edge: LayoutEdge, ids: ReadonlySet<string>): boolean {
  if (edge.source === edge.target) {
    return false;
  }
  return ids.has(edge.source) && ids.has(edge.target);
}
