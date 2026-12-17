/**
 * First positions for a drawing. The open note starts at the origin and its
 * neighbours take a ring around it, so a depth-1 drawing is already spread.
 * A later hop fills a disk around the note that links it: fanning those notes
 * away from the parent leaves a hub's neighbours on a semicircle.
 * Saved coordinates are copied as they are: a previous layout is not redrawn.
 */

export interface PlacementNode {
  id: string;
  /** The note a local graph is drawn around. */
  focus?: boolean;
}

export interface PlacementEdge {
  source: string;
  target: string;
}

export interface Point {
  x: number;
  y: number;
}

/** Rest length shared, in spirit, with the layout worker's link force. */
const LINK_DISTANCE = 1;
/** Closest two seeded nodes may start. The force pass keeps them apart. */
const MIN_GAP = 0.65;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function place(
  nodes: readonly PlacementNode[],
  edges: readonly PlacementEdge[],
  saved: ReadonlyMap<string, Point>,
  positions: Map<string, Point>,
): void {
  // Callers pass their live positions as `saved`: copy before clearing.
  const known = new Map(saved);
  positions.clear();
  keepSaved(nodes, known, positions);
  placeFocus(nodes, positions);
  placeNeighbourRings(nodes, edges, positions);
  placeUnconnected(nodes, positions);
}

function keepSaved(
  nodes: readonly PlacementNode[],
  saved: ReadonlyMap<string, Point>,
  positions: Map<string, Point>,
): void {
  for (const node of nodes) {
    const point = saved.get(node.id);
    if (!point) {
      continue;
    }
    positions.set(node.id, { x: point.x, y: point.y });
  }
}

function placeFocus(
  nodes: readonly PlacementNode[],
  positions: Map<string, Point>,
): void {
  const focus = nodes.find((node) => node.focus);
  if (!focus || positions.has(focus.id)) {
    return;
  }
  positions.set(focus.id, { x: 0, y: 0 });
}

function placeNeighbourRings(
  nodes: readonly PlacementNode[],
  edges: readonly PlacementEdge[],
  positions: Map<string, Point>,
): void {
  const links = adjacency(nodes, edges);
  const parentOf = new Map<string, string>();
  // The open note claims its neighbours before any other anchor, even when a
  // saved node is listed first.
  const order = nodesAroundFocus(nodes);
  let grew = true;
  while (grew) {
    grew = placeWave(order, links, positions, parentOf);
  }
}

function nodesAroundFocus(
  nodes: readonly PlacementNode[],
): readonly PlacementNode[] {
  const focus: PlacementNode[] = [];
  const rest: PlacementNode[] = [];
  for (const node of nodes) {
    if (node.focus) {
      focus.push(node);
    } else {
      rest.push(node);
    }
  }
  return focus.concat(rest);
}

function placeWave(
  nodes: readonly PlacementNode[],
  links: Map<string, string[]>,
  positions: Map<string, Point>,
  parentOf: Map<string, string>,
): boolean {
  const wave = collectWave(nodes, links, positions);
  for (const [centerId, pending] of wave) {
    seatAround(centerId, pending, positions, parentOf);
  }
  return wave.size > 0;
}

function collectWave(
  nodes: readonly PlacementNode[],
  links: Map<string, string[]>,
  positions: Map<string, Point>,
): Map<string, string[]> {
  const claimed = new Set<string>();
  const wave = new Map<string, string[]>();
  for (const node of nodes) {
    if (!positions.has(node.id)) {
      continue;
    }
    const pending = unplacedNeighbours(
      links.get(node.id) ?? [],
      positions,
      claimed,
    );
    if (pending.length === 0) {
      continue;
    }
    wave.set(node.id, pending);
  }
  return wave;
}

function unplacedNeighbours(
  neighbours: readonly string[],
  positions: Map<string, Point>,
  claimed: Set<string>,
): string[] {
  const pending: string[] = [];
  for (const id of neighbours) {
    if (positions.has(id) || claimed.has(id)) {
      continue;
    }
    claimed.add(id);
    pending.push(id);
  }
  return pending;
}

function seatAround(
  centerId: string,
  pending: readonly string[],
  positions: Map<string, Point>,
  parentOf: Map<string, string>,
): void {
  const center = positions.get(centerId);
  if (!center) {
    return;
  }
  const parent = placedParent(parentOf.get(centerId), positions);
  seatRing(center, parent, pending, positions);
  for (const id of pending) {
    parentOf.set(id, centerId);
  }
}

function placedParent(
  parentId: string | undefined,
  positions: Map<string, Point>,
): Point | undefined {
  if (!parentId) {
    return undefined;
  }
  return positions.get(parentId);
}

function seatRing(
  center: Point,
  parent: Point | undefined,
  pending: readonly string[],
  positions: Map<string, Point>,
): void {
  if (pending.length === 0) {
    return;
  }
  // One child steps outward. A crowd wraps the parent, or the seed is an arc.
  if (parent && pending.length > 1) {
    seatDisk(center, parent, pending, positions);
    return;
  }
  const spread = ringSpread(pending.length, bearingOf(center, parent));
  const radius = ringRadius(pending.length, spread.step);
  for (let index = 0; index < pending.length; index += 1) {
    const id = pending[index];
    const angle = spread.angles[index];
    if (!id || angle === undefined) {
      continue;
    }
    claim(positions, id, pointOnRing(center, angle, radius));
  }
}

function bearingOf(
  center: Point,
  parent: Point | undefined,
): number | undefined {
  if (!parent) {
    return undefined;
  }
  return Math.atan2(center.y - parent.y, center.x - parent.x);
}

interface Spread {
  angles: number[];
  step: number;
}

function ringSpread(count: number, outward: number | undefined): Spread {
  if (count <= 1) {
    return { step: Math.PI, angles: [outward ?? -Math.PI / 2] };
  }
  const step = (2 * Math.PI) / count;
  return { step, angles: anglesFrom(-Math.PI / 2, count, step) };
}

function seatDisk(
  center: Point,
  parent: Point,
  pending: readonly string[],
  positions: Map<string, Point>,
): void {
  const outward = bearingOf(center, parent) ?? 0;
  for (let index = 0; index < pending.length; index += 1) {
    const id = pending[index];
    if (!id) {
      continue;
    }
    const angle = outward + index * GOLDEN_ANGLE;
    claim(positions, id, diskPoint(center, angle, index));
  }
}

function diskPoint(center: Point, angle: number, index: number): Point {
  // sqrt keeps the area per note roughly constant, so the radius grows with
  // the crowd instead of every note sitting on one stretched ring.
  const radius = MIN_GAP * Math.sqrt(index + 1);
  return pointOnRing(center, angle, radius);
}

function anglesFrom(start: number, count: number, step: number): number[] {
  const angles: number[] = [];
  for (let index = 0; index < count; index += 1) {
    angles.push(start + index * step);
  }
  return angles;
}

function ringRadius(count: number, step: number): number {
  if (count <= 1) {
    return LINK_DISTANCE;
  }
  const chord = 2 * Math.sin(step / 2);
  if (chord <= 1e-6) {
    return LINK_DISTANCE;
  }
  return Math.max(LINK_DISTANCE, MIN_GAP / chord);
}

function pointOnRing(center: Point, angle: number, radius: number): Point {
  return {
    x: center.x + Math.cos(angle) * radius,
    y: center.y + Math.sin(angle) * radius,
  };
}

function claim(positions: Map<string, Point>, id: string, point: Point): void {
  positions.set(id, freePoint(positions, point));
}

function freePoint(positions: ReadonlyMap<string, Point>, point: Point): Point {
  let next = point;
  let spin = 0;
  while (closest(positions, next) < MIN_GAP && spin < 48) {
    spin += 1;
    next = nudge(point, spin);
  }
  while (closest(positions, next) < 1e-4 && spin < 96) {
    spin += 1;
    next = nudge(point, spin);
  }
  return next;
}

function closest(positions: ReadonlyMap<string, Point>, point: Point): number {
  let best = Infinity;
  for (const existing of positions.values()) {
    const gap = Math.hypot(existing.x - point.x, existing.y - point.y);
    if (gap < best) {
      best = gap;
    }
  }
  return best;
}

function nudge(point: Point, spin: number): Point {
  const radius = MIN_GAP * Math.sqrt(spin);
  const angle = spin * GOLDEN_ANGLE;
  return {
    x: point.x + Math.cos(angle) * radius,
    y: point.y + Math.sin(angle) * radius,
  };
}

function placeUnconnected(
  nodes: readonly PlacementNode[],
  positions: Map<string, Point>,
): void {
  for (const node of nodes) {
    if (positions.has(node.id)) {
      continue;
    }
    claim(positions, node.id, hashPosition(node.id));
  }
}

function hashPosition(id: string): Point {
  let hash = 0;
  for (const char of id) {
    hash = Math.imul(hash, 31) + char.charCodeAt(0);
  }
  const mixed = Math.abs(hash);
  const angle = (mixed % 628) / 100;
  // Outside the focus ring, so an unlinked note does not land on a neighbour.
  const radius = 2 + (mixed % 80) / 100;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function adjacency(
  nodes: readonly PlacementNode[],
  edges: readonly PlacementEdge[],
): Map<string, string[]> {
  const ids = new Set(nodes.map((node) => node.id));
  const links = new Map<string, string[]>();
  for (const node of nodes) {
    links.set(node.id, []);
  }
  for (const edge of edges) {
    addNeighbour(links, ids, edge.source, edge.target);
    addNeighbour(links, ids, edge.target, edge.source);
  }
  return links;
}

function addNeighbour(
  links: Map<string, string[]>,
  ids: ReadonlySet<string>,
  from: string,
  to: string,
): void {
  if (from === to || !ids.has(from) || !ids.has(to)) {
    return;
  }
  const list = links.get(from);
  if (!list || list.includes(to)) {
    return;
  }
  list.push(to);
}
