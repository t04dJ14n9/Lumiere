/**
 * First positions for a drawing. The open note starts at the origin and its
 * neighbours take a ring around it, so a depth-1 drawing is already spread.
 * A later hop fills a disk around the note that links it: fanning those notes
 * away from the parent leaves a hub's neighbours on a semicircle.
 * Saved coordinates are copied as they are: a previous layout is not redrawn,
 * and a new dot that links none of them starts just outside it.
 */
import {
  adjacency,
  diskPoint,
  GOLDEN_ANGLE,
  MIN_GAP,
  ONE_LINK,
  pointOnRing,
  reach,
  type PlacementEdge,
  type PlacementNode,
  type Point,
} from "./placement-links";
import { placeMany } from "./placement-many";
import { SeedGrid } from "./seed-grid";

export type { PlacementEdge, PlacementNode, Point };

/**
 * The layout worker's rest length for a link. Drawings are in its units;
 * seeding below counts in links.
 */
export const LINK_DISTANCE = 30;
/** Past this many new notes, rings and crowding checks cost seconds. */
const SPIRAL_ABOVE = 2000;

/**
 * Positions for a drawing, in the layout's units: saved ones as they are, the
 * rest near what they link, or outside the saved ones.
 */
export function placeForLayout(
  nodes: readonly PlacementNode[],
  edges: readonly PlacementEdge[],
  saved: ReadonlyMap<string, Point>,
  positions: Map<string, Point>,
): void {
  const kept = new Map<string, Point>();
  const inLinks = new Map<string, Point>();
  for (const node of nodes) {
    const point = saved.get(node.id);
    if (point) {
      kept.set(node.id, { x: point.x, y: point.y });
      inLinks.set(node.id, {
        x: point.x / LINK_DISTANCE,
        y: point.y / LINK_DISTANCE,
      });
    }
  }
  const seeded = new Map<string, Point>();
  if (nodes.length - kept.size > SPIRAL_ABOVE) {
    placeMany(nodes, edges, inLinks, seeded);
  } else {
    place(nodes, edges, inLinks, seeded);
  }
  positions.clear();
  for (const [id, point] of seeded) {
    positions.set(
      id,
      kept.get(id) ?? {
        x: point.x * LINK_DISTANCE,
        y: point.y * LINK_DISTANCE,
      },
    );
  }
}

export function place(
  nodes: readonly PlacementNode[],
  edges: readonly PlacementEdge[],
  saved: ReadonlyMap<string, Point>,
  positions: Map<string, Point>,
): void {
  // Callers pass their live positions as `saved`, so seed into a fresh grid.
  const seeded = new SeedGrid(MIN_GAP);
  keepSaved(nodes, saved, seeded);
  const links = adjacency(nodes, edges);
  // Measured before anything is added to the kept dots.
  const rim = reach(seeded, links);
  placeFocus(nodes, seeded);
  placeNeighbourRings(nodes, links, seeded);
  placeUnconnected(nodes, links, seeded, rim);
  positions.clear();
  for (const [id, point] of seeded) {
    positions.set(id, point);
  }
}

function keepSaved(
  nodes: readonly PlacementNode[],
  saved: ReadonlyMap<string, Point>,
  positions: SeedGrid,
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
  positions: SeedGrid,
): void {
  const focus = nodes.find((node) => node.focus);
  if (!focus || positions.has(focus.id)) {
    return;
  }
  positions.set(focus.id, { x: 0, y: 0 });
}

function placeNeighbourRings(
  nodes: readonly PlacementNode[],
  links: Map<string, string[]>,
  positions: SeedGrid,
): void {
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
  positions: SeedGrid,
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
  positions: SeedGrid,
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
  positions: SeedGrid,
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
  positions: SeedGrid,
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
  positions: SeedGrid,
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
  positions: SeedGrid,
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
  positions: SeedGrid,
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

function anglesFrom(start: number, count: number, step: number): number[] {
  const angles: number[] = [];
  for (let index = 0; index < count; index += 1) {
    angles.push(start + index * step);
  }
  return angles;
}

function ringRadius(count: number, step: number): number {
  if (count <= 1) {
    return ONE_LINK;
  }
  const chord = 2 * Math.sin(step / 2);
  if (chord <= 1e-6) {
    return ONE_LINK;
  }
  return Math.max(ONE_LINK, MIN_GAP / chord);
}

function claim(positions: SeedGrid, id: string, point: Point): void {
  positions.set(id, freePoint(positions, point));
}

function freePoint(positions: SeedGrid, point: Point): Point {
  let next = point;
  let spin = 0;
  while (positions.crowded(next, MIN_GAP) && spin < 48) {
    spin += 1;
    next = nudge(point, spin);
  }
  while (positions.crowded(next, 1e-4) && spin < 96) {
    spin += 1;
    next = nudge(point, spin);
  }
  return next;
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
  links: Map<string, string[]>,
  positions: SeedGrid,
  rim: number | undefined,
): void {
  for (const node of nodes) {
    if (positions.has(node.id)) {
      continue;
    }
    claim(positions, node.id, hashPosition(node.id, rim ?? 0));
    // Outside a kept drawing, what only this dot links comes out with it.
    if (rim !== undefined) {
      growFrom(node.id, links, positions);
    }
  }
}

/** Seat what a dot just placed leads to, ring after ring. */
function growFrom(
  root: string,
  links: Map<string, string[]>,
  positions: SeedGrid,
): void {
  const parentOf = new Map<string, string>();
  const claimed = new Set<string>();
  const queue = [root];
  for (let at = 0; at < queue.length; at += 1) {
    const near = links.get(queue[at]!) ?? [];
    const pending = unplacedNeighbours(near, positions, claimed);
    seatAround(queue[at]!, pending, positions, parentOf);
    queue.push(...pending);
  }
}

function hashPosition(id: string, rim: number): Point {
  let hash = 0;
  for (const char of id) {
    hash = Math.imul(hash, 31) + char.charCodeAt(0);
  }
  const mixed = Math.abs(hash);
  const angle = (mixed % 628) / 100;
  // Outside the focus ring and a kept drawing, so that an unlinked note does
  // not land among dots it has nothing to do with.
  const radius = Math.max(rim, ONE_LINK) + ONE_LINK + (mixed % 80) / 100;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}
