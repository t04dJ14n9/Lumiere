import type { LocalSnapshot } from "../../plugins/graph/local-snapshot";

/** The focus and node set: a drawing whose key changes is laid out again. */
export function layoutKey(snapshot: LocalSnapshot): string {
  return [
    `focus:${snapshot.focusId ?? ""}`,
    ...snapshot.nodes.map((node) => node.id).sort(),
  ].join("\n");
}
