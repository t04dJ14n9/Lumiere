import { WidgetType } from "@codemirror/view";
import type { RenderBlock } from "./api";
import { markdownBlockEstimatedHeight } from "../../webview/ui/markdown-block-height";

/**
 * Stand-in for a Live Preview block widget whose renderer has not loaded yet
 * (`pending-blocks.ts`). Keeps CodeMirror's height map honest via
 * `estimatedHeight` / minHeight without running Mermaid, MathJax, embed
 * fetches or table DOM.
 */
export class DeferredBlockWidget extends WidgetType {
  constructor(readonly block: RenderBlock) {
    super();
  }

  override eq(other: DeferredBlockWidget): boolean {
    return (
      this.block.kind === other.block.kind &&
      this.block.source === other.block.source
    );
  }

  override toDOM(): HTMLElement {
    const shell = document.createElement("div");
    shell.className = `hybrid-block hybrid-deferred hybrid-${this.block.kind}`;
    shell.setAttribute("data-deferred-block", this.block.kind);
    const reserve = this.estimatedHeight;
    if (reserve > 0 && shell.style) {
      shell.style.minHeight = `${reserve}px`;
    }
    return shell;
  }

  override get estimatedHeight(): number {
    return deferredBlockHeight(this.block);
  }
}

/**
 * Cheap height reserve without constructing feature widgets. Tables use a
 * row×cell estimate aligned with `tables/estimated-height` (kept local so
 * livePreview does not import sibling plugins). Everything else shares the
 * MarkdownBlock estimator (math / Mermaid / callout / HTML / embeds).
 */
function deferredBlockHeight(block: RenderBlock): number {
  if (block.kind === "Table") {
    const rows = block.source
      .split("\n")
      .filter((line) => /^\s*\|/.test(line)).length;
    const row = 8 + 16 * 1.3;
    return 24 + Math.max(1, rows) * row;
  }
  return markdownBlockEstimatedHeight(block.source);
}
