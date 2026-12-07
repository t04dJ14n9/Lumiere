import type { Resource } from "../resources/api";
import type { OpenBaseTarget } from "./base-embed-views";

/**
 * Draws a base in its embed. The Bases runtime (YAML, formulas, the views) is
 * a third of the embeds feature's code, and a note with no base never needs
 * it: it is fetched with the first base shown.
 */
export async function mountBaseEmbed(options: {
  node: HTMLElement;
  target: string;
  resource: Resource;
  wiki: boolean;
  /** Aborted when the embed is released (its file changed, or the pass ended). */
  signal: AbortSignal;
  isActive(): boolean;
  open: OpenBaseTarget;
}): Promise<void> {
  const { node, target, resource, wiki, signal, isActive, open } = options;
  const { renderBaseEmbed } = await import("./base-embed");
  // Released while the runtime loaded: nothing is left to draw into.
  if (!isActive() || signal.aborted) {
    return;
  }
  renderBaseEmbed(node, { target, wiki, resource, open });
}
