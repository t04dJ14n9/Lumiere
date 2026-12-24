import { t } from "@workshop/l10n";
import type * as BaseRuntime from "./base-embed";
import { RENDER_PENDING_ATTRIBUTE } from "../render/api";
import type { BaseNoteEntry, Resource, Resources } from "../resources/api";
import type { OpenBaseTarget } from "./base-links";
import type { BaseHost, BasePicture } from "./base-values";
import type { DatePreferences } from "../../markdown/properties/dates/preferences";

/** The reader's Properties date settings; the system's way when not given. */
export interface BaseDates {
  dates?: (() => DatePreferences | undefined) | undefined;
}

/** Draws a base in its embed, fetching the Bases runtime with the first base shown. */
export async function mountBaseEmbed(
  options: BaseDates & {
    node: HTMLElement;
    target: string;
    resource: Resource;
    /** The render pass the embed is in: its files, and how it draws HTML. */
    from: {
      resources: Resources;
      render?: BaseHost["render"];
      pass?: { measure(): void };
    };
    wiki: boolean;
    /** Aborted when the embed is released (its file changed, or the pass ended). */
    signal: AbortSignal;
    open: OpenBaseTarget;
  },
): Promise<void> {
  const { node, target, resource, wiki, signal, open } = options;
  const { resources, render, pass } = options.from;
  const runtime = await import("./base-embed");
  const entries = await withOtherFiles(runtime, {
    text: resource.text ?? "",
    notes: resource.entries ?? [],
    resources,
  });
  // Released while the runtime loaded: nothing is left to draw into.
  if (signal.aborted) {
    return;
  }
  runtime.renderBaseEmbed(node, {
    target,
    wiki,
    resource: { ...resource, entries },
    open,
    dates: options.dates,
    picture: vaultPictures(resources),
    ...(render && { host: { render, measure: () => pass?.measure() } }),
  });
}

/** A vault picture, found from the file that names it. */
function vaultPictures(resources: Resources): BasePicture {
  return async (target, note) => (await resources.picture?.(target, note))?.url;
}

/** The notes, and the other files the base written in `text` can use. */
async function withOtherFiles(
  runtime: typeof BaseRuntime,
  base: { text: string; notes: BaseNoteEntry[]; resources: Resources },
): Promise<BaseNoteEntry[]> {
  const scope = runtime.baseFileScope(base.text);
  if (scope === false || !base.resources.baseFiles) {
    return base.notes;
  }
  return [...base.notes, ...(await base.resources.baseFiles(scope))];
}

interface BaseBlock extends BaseDates {
  fence: HTMLElement;
  /** The block's YAML, the same as a `.base` file's. */
  text: string;
  source: string | undefined;
  resources: Resources;
  /** Without it, web pictures and HTML are not drawn. */
  render?: BaseHost["render"];
  signal: AbortSignal;
  /** Called when the block is drawn, as it changes the block's height. */
  measure(): void;
  open: OpenBaseTarget;
}

/**
 * Draws a fenced `base` block in place of `fence` (its `<pre>`), with the note
 * at `source` as the base's `this`, as Obsidian does. The Bases runtime and
 * the vault's notes load together, and only once a block is shown.
 */
export async function mountBaseBlock(options: BaseBlock): Promise<void> {
  const { fence, text, source, resources, render, signal } = options;
  const node = fence.ownerDocument.createElement("div");
  node.setAttribute(RENDER_PENDING_ATTRIBUTE, "");
  fence.replaceWith(node);
  try {
    if (!resources.bases) {
      throw new Error(t("Bases are not available here"));
    }
    const [runtime, { entries: notes, thisEntry }] = await Promise.all([
      import("./base-embed"),
      resources.bases(source),
    ]);
    const yaml = leadingTabsAsSpaces(text);
    const entries = await withOtherFiles(runtime, {
      text: yaml,
      notes,
      resources,
    });
    if (signal.aborted) {
      return;
    }
    const resource: Resource = {
      kind: "base",
      source: source ?? "",
      url: "",
      text: yaml,
      entries,
      ...(thisEntry && { thisEntry }),
    };
    runtime.renderBaseEmbed(node, {
      wiki: true,
      resource,
      open: options.open,
      dates: options.dates,
      picture: vaultPictures(resources),
      ...(render && { host: { render, measure: options.measure } }),
    });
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
