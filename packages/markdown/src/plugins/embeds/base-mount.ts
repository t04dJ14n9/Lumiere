import { t } from "@workshop/l10n";
import { RENDER_PENDING_ATTRIBUTE } from "../render/api";
import type { Resource, Resources } from "../resources/api";
import type { OpenBaseTarget } from "./base-embed-views";

/** How a base writes a date; the system's way when not given. */
export interface BaseDates {
  formatDate?: ((stored: string) => string) | undefined;
}

/** Draws a base in its embed, fetching the Bases runtime with the first base shown. */
export async function mountBaseEmbed(
  options: {
    node: HTMLElement;
    target: string;
    resource: Resource;
    wiki: boolean;
    /** Aborted when the embed is released (its file changed, or the pass ended). */
    signal: AbortSignal;
    isActive(): boolean;
    open: OpenBaseTarget;
  } & BaseDates,
): Promise<void> {
  const { node, target, resource, wiki, signal, isActive, open } = options;
  const { renderBaseEmbed } = await import("./base-embed");
  // Released while the runtime loaded: nothing is left to draw into.
  if (!isActive() || signal.aborted) {
    return;
  }
  const { formatDate } = options;
  renderBaseEmbed(node, { target, wiki, resource, open, formatDate });
}

/**
 * Draws a fenced `base` block in place of `fence` (its `<pre>`), with the note
 * at `source` as the base's `this`, as Obsidian does. The Bases runtime and
 * the vault's notes load together, and only once a block is shown.
 */
export async function mountBaseBlock(
  options: {
    fence: HTMLElement;
    /** The block's YAML, the same as a `.base` file's. */
    text: string;
    source: string | undefined;
    resources: Resources;
    signal: AbortSignal;
    /** Called when the block is drawn, as it changes the block's height. */
    measure(): void;
    open: OpenBaseTarget;
  } & BaseDates,
): Promise<void> {
  const { fence, text, source, resources, signal } = options;
  const node = fence.ownerDocument.createElement("div");
  node.setAttribute(RENDER_PENDING_ATTRIBUTE, "");
  fence.replaceWith(node);
  try {
    if (!resources.bases) {
      throw new Error(t("Bases are not available here"));
    }
    const [{ renderBaseEmbed }, { entries, thisEntry }] = await Promise.all([
      import("./base-embed"),
      resources.bases(source),
    ]);
    if (signal.aborted) {
      return;
    }
    const resource: Resource = {
      kind: "base",
      source: source ?? "",
      url: "",
      text: leadingTabsAsSpaces(text),
      entries,
      ...(thisEntry && { thisEntry }),
    };
    const { open, formatDate } = options;
    renderBaseEmbed(node, { wiki: true, resource, open, formatDate });
  } catch (error) {
    if (signal.aborted) {
      return;
    }
    node.className = "bases-embed bases-error markdown-embed-error";
    node.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    node.removeAttribute(RENDER_PENDING_ATTRIBUTE);
    if (!signal.aborted) {
      options.measure();
    }
  }
}

/**
 * YAML refuses tabs as indentation, and a block typed in the note often has
 * them: Obsidian reads each leading tab as four spaces before parsing.
 */
export function leadingTabsAsSpaces(text: string): string {
  return text.replace(/^\t+/gm, (tabs) => "    ".repeat(tabs.length));
}
