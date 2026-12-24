/** What both ways of seeding a drawing share: links, seats and reach. */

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

/** One link, as seeding counts. */
export const ONE_LINK = 1;
/** Closest two seeded nodes may start. The force pass keeps them apart. */
export const MIN_GAP = 0.65;
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function adjacency(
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

export function pointOnRing(
  center: Point,
  angle: number,
  radius: number,
): Point {
  return {
    x: center.x + Math.cos(angle) * radius,
    y: center.y + Math.sin(angle) * radius,
  };
}

export function diskPoint(center: Point, angle: number, index: number): Point {
  // sqrt keeps the area per note roughly constant, so the radius grows with
  // the crowd instead of every note sitting on one stretched ring.
  const radius = MIN_GAP * Math.sqrt(index + 1);
  return pointOnRing(center, angle, radius);
}

/**
 * How far out the kept dots go, in links; `undefined` with none. Linked dots
 * measure it where there are any: a lone note is itself started outside, and
 * counting it would push each next one farther.
 */
export function reach(
  kept: Iterable<readonly [string, Point]>,
  links: ReadonlyMap<string, string[]>,
): number | undefined {
  let farthest: number | undefined;
  let farthestLinked: number | undefined;
  for (const [id, point] of kept) {
    const out = Math.hypot(point.x, point.y);
    farthest = Math.max(farthest ?? 0, out);
    if (links.get(id)?.length) {
      farthestLinked = Math.max(farthestLinked ?? 0, out);
    }
  }
  return farthestLinked ?? farthest;
}
