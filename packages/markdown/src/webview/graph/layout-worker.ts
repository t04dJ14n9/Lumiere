export interface LayoutPoint {
  id: string;
  x: number;
  y: number;
}

export interface LayoutEdge {
  source: string;
  target: string;
}

interface Force {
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

/** Fixed budget. The seed is already on screen; this only settles it. */
export const MAX_STEPS = 120;
const POST_EVERY = 8;
/** Same unit as the seed ring, so a readable link is already near rest. */
const LINK_DISTANCE = 1;
const CENTER = 0.03;
const REPEL = 0.18;
const REPEL_CAP = 2;
const LINK = 0.22;
const MAX_DISPLACEMENT = 0.3;
/** Every pair is cheap for a local graph. A vault graph shares this worker. */
const ALL_PAIRS_LIMIT = 200;
const SAMPLE_COUNT = 32;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

let scope: WorkerHost | undefined;
let stopped = false;

boot();

function boot(): void {
  if (!isDedicatedWorker()) {
    return;
  }
  scope = globalThis as unknown as WorkerHost;
  scope.onmessage = (event) => {
    const message = event.data;
    if (!message || message.type === "stop") {
      stopped = true;
      return;
    }
    stopped = false;
    run(message.nodes, message.edges);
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

function run(
  nodes: readonly LayoutPoint[],
  edges: readonly LayoutEdge[],
): void {
  const points = nodes.map((node) => ({ ...node }));
  let step = 0;
  const tick = () => {
    if (stopped) {
      return;
    }
    step += 1;
    stepLayout(points, edges, 1 - step / MAX_STEPS);
    // Step 1 is posted in this turn. Later steps yield so `stop` can land.
    if (shouldPost(step)) {
      scope?.postMessage({ type: "positions", positions: points });
    }
    if (step >= MAX_STEPS) {
      scope?.postMessage({ type: "done" });
      return;
    }
    setTimeout(tick, 0);
  };
  tick();
}

function shouldPost(step: number): boolean {
  return step === 1 || step % POST_EVERY === 0 || step === MAX_STEPS;
}

/**
 * One cooled step: pull toward the origin, push nodes apart, and spring
 * each link toward a rest length. Mutates `points`.
 */
export function stepLayout(
  points: LayoutPoint[],
  edges: readonly LayoutEdge[],
  cooling: number,
): void {
  const force = points.map(() => ({ x: 0, y: 0 }));
  pullTowardOrigin(points, force);
  repel(points, force);
  pullLinks(points, edges, force);
  movePoints(points, force, cooling);
}

function pullTowardOrigin(
  points: readonly LayoutPoint[],
  force: Force[],
): void {
  for (let at = 0; at < points.length; at += 1) {
    const point = points[at];
    const push = force[at];
    if (!point || !push) {
      continue;
    }
    push.x -= point.x * CENTER;
    push.y -= point.y * CENTER;
  }
}

function repel(points: readonly LayoutPoint[], force: Force[]): void {
  if (points.length <= ALL_PAIRS_LIMIT) {
    repelAll(points, force);
    return;
  }
  repelSampled(points, force);
}

function repelAll(points: readonly LayoutPoint[], force: Force[]): void {
  for (let left = 0; left < points.length; left += 1) {
    for (let right = left + 1; right < points.length; right += 1) {
      pushApart(points, force, left, right);
    }
  }
}

function repelSampled(points: readonly LayoutPoint[], force: Force[]): void {
  const count = points.length;
  const stride = Math.max(1, Math.floor(count / SAMPLE_COUNT));
  for (let left = 0; left < count; left += 1) {
    for (let hop = 1; hop <= SAMPLE_COUNT; hop += 1) {
      const right = (left + hop * stride) % count;
      if (right === left) {
        continue;
      }
      pushApart(points, force, left, right);
    }
  }
}

function pushApart(
  points: readonly LayoutPoint[],
  force: Force[],
  left: number,
  right: number,
): void {
  const split = separation(points, force, left, right);
  if (!split) {
    return;
  }
  const magnitude = repelMagnitude(split.distance);
  split.fa.x += split.x * magnitude;
  split.fa.y += split.y * magnitude;
  split.fb.x -= split.x * magnitude;
  split.fb.y -= split.y * magnitude;
}

function repelMagnitude(distance: number): number {
  const magnitude = REPEL / (distance * distance);
  if (magnitude > REPEL_CAP) {
    return REPEL_CAP;
  }
  return magnitude;
}

function pullLinks(
  points: readonly LayoutPoint[],
  edges: readonly LayoutEdge[],
  force: Force[],
): void {
  const index = new Map(points.map((point, at) => [point.id, at]));
  for (const edge of edges) {
    const source = index.get(edge.source);
    const target = index.get(edge.target);
    if (source === undefined || target === undefined || source === target) {
      continue;
    }
    springBetween(points, force, source, target);
  }
}

function springBetween(
  points: readonly LayoutPoint[],
  force: Force[],
  source: number,
  target: number,
): void {
  const split = separation(points, force, source, target);
  if (!split) {
    return;
  }
  // Positive when the link is too long: each end steps toward the other.
  const magnitude = (split.distance - LINK_DISTANCE) * LINK;
  split.fa.x -= split.x * magnitude;
  split.fa.y -= split.y * magnitude;
  split.fb.x += split.x * magnitude;
  split.fb.y += split.y * magnitude;
}

interface Split {
  x: number;
  y: number;
  distance: number;
  fa: Force;
  fb: Force;
}

/** Unit vector from `right` toward `left`, so repel adds it to the left node. */
function separation(
  points: readonly LayoutPoint[],
  force: Force[],
  left: number,
  right: number,
): Split | undefined {
  if (left === right) {
    return undefined;
  }
  const a = points[left];
  const b = points[right];
  const fa = force[left];
  const fb = force[right];
  if (!a || !b || !fa || !fb) {
    return undefined;
  }
  const away = unitAway(a, b, left, right);
  return { ...away, fa, fb };
}

function unitAway(
  a: LayoutPoint,
  b: LayoutPoint,
  left: number,
  right: number,
): { x: number; y: number; distance: number } {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const distance = Math.hypot(dx, dy);
  if (distance >= 1e-4) {
    return { x: dx / distance, y: dy / distance, distance };
  }
  const angle = (left * 17 + right * 13 + 1) * GOLDEN_ANGLE;
  return { x: Math.cos(angle), y: Math.sin(angle), distance: 0.04 };
}

function movePoints(
  points: LayoutPoint[],
  force: readonly Force[],
  cooling: number,
): void {
  const scale = cooling > 0 ? cooling : 0;
  for (let at = 0; at < points.length; at += 1) {
    shiftPoint(points[at], force[at], scale);
  }
}

function shiftPoint(
  point: LayoutPoint | undefined,
  push: Force | undefined,
  scale: number,
): void {
  if (!point || !push) {
    return;
  }
  let x = push.x * scale;
  let y = push.y * scale;
  const speed = Math.hypot(x, y);
  if (speed > MAX_DISPLACEMENT) {
    x = (x / speed) * MAX_DISPLACEMENT;
    y = (y / speed) * MAX_DISPLACEMENT;
  }
  point.x += x;
  point.y += y;
}
