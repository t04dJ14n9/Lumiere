import type { Context } from "@workshop/core";
import type {} from "../livePreview/api";
import type {} from "../render/api";
import type {} from "../resources/api";
import {
  FENCED_PREVIEW,
  MarkdownBlock,
} from "../../webview/ui/markdown-widget";
import { protocol as links } from "../links/protocol";
import { mountBaseBlock } from "./base-mount";
import { BASE_BLOCK_HEIGHT } from "./estimated-height";
import type {} from "../properties/api";

/** Whether a fence's info string names a Bases block (```base). */
export function isBaseFence(info: string): boolean {
  return info.trim().split(/\s+/)[0]?.toLowerCase() === "base";
}

/**
 * A fenced `base` block is a base written in the note itself, as Obsidian
 * draws it: its view in place of the code, the source on the caret.
 */
export function registerBaseBlocks(ctx: Context): void {
  ctx.effect(() =>
    ctx.livePreview.block({
      kind: "embed",
      nodes: ["FencedCode"],
      editing: "reveal",
      match(node, state) {
        const info = node.node.getChild("CodeInfo");
        return (
          node.name === "FencedCode" &&
          info !== null &&
          isBaseFence(state.sliceDoc(info.from, info.to))
        );
      },
      widget: (block) => new BaseBlock(block, ctx.render, FENCED_PREVIEW),
    }),
  );
  registerBaseFences(ctx);
}

/** MarkdownBlock with a view-sized height reserve for off-viewport remounts. */
class BaseBlock extends MarkdownBlock {
  override get estimatedHeight(): number {
    return BASE_BLOCK_HEIGHT;
  }
}

function registerBaseFences(ctx: Context): void {
  ctx.on("render/fence", (fence, pass) => {
    if (!isBaseFence(fence.language)) {
      return undefined;
    }
    const drawn = new AbortController();
    pass.onDispose(() => drawn.abort());
    void mountBaseBlock({
      fence: fence.element,
      text: fence.source,
      source: pass.documentUri,
      resources: ctx.resources,
      render: ctx.render,
      signal: drawn.signal,
      measure: () => pass.measure(),
      dates: () => ctx.bail("properties/datePreferences"),
      open: (href, wiki) => {
        void ctx.rpc
          .call(links, "open", {
            href,
            wiki,
            side: false,
            ...(pass.documentUri === undefined
              ? {}
              : { source: pass.documentUri }),
          })
          .catch((error) => ctx.logger.warn("Open base link failed", error));
      },
    });
    return true;
  });
}
