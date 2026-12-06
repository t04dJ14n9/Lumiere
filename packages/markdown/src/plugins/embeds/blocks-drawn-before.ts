import type { Context } from "@workshop/core";
import { HTML_MEDIA_PATH } from "./html-media";

/**
 * Draw again the blocks Live Preview drew before Embeds started. An HTML
 * block is drawn at first paint, before the first-view features load, and
 * nothing draws it again once they have (webview/features.ts skips that on
 * first open), so the image placeholders and media paths it holds
 * (render/html-images.ts) would never be resolved. Called once Embeds takes `render/postProcess`.
 */
export function redrawBlocksDrawnBeforeEmbeds(ctx: Context): void {
  if (holdsUnresolvedPlaceholder(ctx.editor.view.contentDOM)) {
    ctx.emit("render/changed");
  }
}

/**
 * Whether a rendered block in `root` holds an embed placeholder. Before
 * Embeds starts, none was resolved: a pass inserts its HTML and runs its
 * post-processing in the same turn, so any placeholder already in the page
 * was post-processed without Embeds.
 */
export function holdsUnresolvedPlaceholder(root: ParentNode): boolean {
  return (
    root.querySelector(
      `.markdown-rendered :is([data-resource], ${HTML_MEDIA_PATH})`,
    ) !== null
  );
}
