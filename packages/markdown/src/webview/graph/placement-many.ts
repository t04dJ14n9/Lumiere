/** Seeding for more new dots than rings and crowding checks can take. */
import {
  adjacency,
  diskPoint,
  GOLDEN_ANGLE,
  ONE_LINK,
  pointOnRing,
  reach,
  type PlacementEdge,
  type PlacementNode,
  type Point,
} from "./placement-links";

/**
 * Many new dots at once, without ring or crowding work. Those a kept dot leads
 * to start beside what links them. The rest fill a spiral with a link's length
 * between turns and between neighbours on it, outside the kept dots, taken from
 * the most linked note outward so that linked notes sit together.
 */
export function placeMany(
  nodes: readonly PlacementNode[],
  edges: readonly PlacementEdge[],
  kept: ReadonlyMap<string, Point>,
  positions: Map<string, Point>,
): void {
  const links = adjacency(nodes, edges);
  const rim = reach(kept, links);
  const inner = rim === undefined ? 0 : rim + ONE_LINK;
  for (const [id, point] of kept) {
    positions.set(id, point);
  }
  seatBeside(links, positions);
  let taken = 0;
  for (const id of breadthFirst(links)) {
    if (positions.has(id)) {
      continue;
    }
    taken += 1;
    const radius = Math.hypot(inner, ONE_LINK * Math.sqrt(taken / Math.PI));
    const angle = (2 * Math.PI * radius) / ONE_LINK;
    positions.set(id, pointOnRing({ x: 0, y: 0 }, angle, radius));
  }
}

/** Give each dot the placed ones lead to a seat on a disk round its leader. */
function seatBeside(
  links: ReadonlyMap<string, string[]>,
  positions: Map<string, Point>,
): void {
  const leaders = [...positions.keys()];
  for (let at = 0; at < leaders.length; at += 1) {
    const center = positions.get(leaders[at]!)!;
    let seat = 0;
    for (const id of links.get(leaders[at]!) ?? []) {
      if (!positions.has(id)) {
        positions.set(id, diskPoint(center, seat * GOLDEN_ANGLE, seat));
        leaders.push(id);
        seat += 1;
      }
    }
  }
}

function breadthFirst(links: ReadonlyMap<string, string[]>): string[] {
  const byLinks = [...links].sort((a, b) => b[1].length - a[1].length);
  const seen = new Set<string>();
  const order: string[] = [];
  for (const [root] of byLinks) {
    if (seen.has(root)) {
      continue;
    }
    seen.add(root);
    let at = order.push(root) - 1;
    for (; at < order.length; at += 1) {
      for (const next of links.get(order[at]!) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          order.push(next);
        }
      }
    }
  }
  return order;
}
