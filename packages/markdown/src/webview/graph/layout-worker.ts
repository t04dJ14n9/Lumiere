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

interface StartMessage {
  type: "start";
  nodes: LayoutPoint[];
  edges: LayoutEdge[];
}

interface WorkerHost {
  onmessage:
    ((event: MessageEvent<StartMessage | { type: "stop" }>) => void) | null;
  postMessage(message: unknown): void;
}

/** Rest length. The seed uses a much smaller unit; the view rescales. */
const LINK_DISTANCE = 30;
/** Constant, so a hub's many leaves are not given a weaker spring than a bridge. */
const LINK_STRENGTH = 0.8;
const CHARGE = -40;
/** Repulsion fades past this, so a leaf feels its hub and siblings, not the whole vault. */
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
    run(message.nodes, message.edges, generation);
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
  const scaled = 50 + Math.round(count * TICKS_PER_NODE);
  if (scaled < MIN_TICKS) {
    return MIN_TICKS;
  }
  if (scaled > MAX_TICKS) {
    return MAX_TICKS;
  }
  return scaled;
}

/** Run the whole budget on a copy. The worker posts the same steps in batches. */
export function settleLayout(
  points: readonly LayoutPoint[],
  edges: readonly LayoutEdge[],
): LayoutPoint[] {
  const sim = createSimulation(points, edges);
  if (!sim) {
    return points.map((point) => ({ ...point }));
  }
  sim.tick(tickBudget(points.length));
  return publish(sim.nodes());
}

function run(
  nodes: readonly LayoutPoint[],
  edges: readonly LayoutEdge[],
  token: number,
): void {
  const sim = createSimulation(nodes, edges);
  if (!sim) {
    post(nodes);
    finish(token);
    return;
  }
  const budget = tickBudget(nodes.length);
  const batch = nodes.length > 500 ? 8 : 20;
  let step = 0;
  const turn = () => {
    if (token !== generation) {
      return;
    }
    step = advance(sim, step, Math.min(batch, budget - step));
    if (token !== generation) {
      return;
    }
    if (step >= budget) {
      finish(token);
      return;
    }
    setTimeout(turn, 0);
  };
  turn();
}

function advance(
  sim: Simulation<SimNode, undefined>,
  step: number,
  count: number,
): number {
  sim.tick(count);
  post(publish(sim.nodes()));
  return step + count;
}

function finish(token: number): void {
  if (token !== generation) {
    return;
  }
  scope?.postMessage({ type: "done" });
}

function post(positions: readonly LayoutPoint[]): void {
  scope?.postMessage({ type: "positions", positions });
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
  sim
    .force("link", linkForce(links))
    .force("charge", chargeForce())
    .force("collide", collideForce())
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

function chargeForce() {
  return forceManyBody<SimNode>()
    .strength(CHARGE)
    .distanceMax(CHARGE_REACH)
    .distanceMin(1);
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

function publish(nodes: readonly SimNode[]): LayoutPoint[] {
  return nodes.map((node) => ({ id: node.id, x: node.x, y: node.y }));
}
