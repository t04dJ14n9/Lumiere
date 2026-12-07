import type { LocalSnapshot } from "../../plugins/graph/local-snapshot";

/**
 * What the canvas draws: focus, nodes and links. A snapshot with the same
 * key (only its status changed, say indexing to ready) leaves the canvas and
 * its running layout alone.
 */
export function drawingKey(snapshot: LocalSnapshot): string {
  return JSON.stringify([
    snapshot.focusId ?? "",
    snapshot.nodes,
    snapshot.edges,
  ]);
}
