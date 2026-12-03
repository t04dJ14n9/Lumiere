import type { Context, Plugin } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../livePreview/api";
import type {} from "../render/api";
import { protocol as links } from "../links/protocol";
import {
  FENCED_PREVIEW,
  MarkdownBlock,
} from "../../webview/ui/markdown-widget";
import { diagramSelection } from "./diagram-selection";
import { DiagramRenderer } from "./renderer";
import { diagramSourceSelection, projectDiagramSelection } from "./selection";
import { watchMermaidTheme } from "./theme";
export function diagramLanguage(info: string): boolean {
  return info.trim().split(/\s+/)[0]?.toLowerCase() === "mermaid";
}
export const diagramsWebview: Plugin = {
  name: "diagrams",
  inject: { required: ["livePreview", "render", "editor"], optional: ["rpc"] },
  apply(ctx) {
    const renderer = new DiagramRenderer(
      ctx.logger,
      undefined,
      (target, place, pass) => {
        void ctx.rpc
          ?.call(links, "open", {
            href: target,
            wiki: true,
            side: place.side,
            tab: place.tab,
            ...(pass.documentUri === undefined
              ? {}
              : { source: pass.documentUri }),
          })
          .catch((error) => ctx.logger.warn("Open diagram link failed", error));
      },
    );
    ctx.effect(() => () => renderer.dispose());
    ctx.effect(() => watchMermaidTheme(() => ctx.emit("render/changed")));
    ctx.effect(() => ctx.editor.extend(diagramSelection()));
    ctx.effect(() => ctx.editor.extend(diagramSourceSelection()));
    registerDiagramBlocks(ctx);
    registerDiagramFences(ctx, renderer);
    // Copy link to this and agent captures on text selected in a
    // rendered diagram get the label's source, not CodeMirror's caret.
    // The mapping is remembered if the command palette or a CodeMirror
    // update clears the typographic DOM selection. Writers such as
    // Insert Template opt out of this projection, and it is not
    // `editor/projectSelection`, which other readers (paste) also call.
    ctx.on("editor/projectDiagramSelection", () =>
      projectDiagramSelection(ctx.editor.view),
    );
  },
};

function registerDiagramBlocks(ctx: Context): void {
  ctx.effect(() =>
    ctx.livePreview.block({
      kind: "diagram",
      nodes: ["FencedCode"],
      editing: "reveal",
      match(node, state) {
        const info = node.node.getChild("CodeInfo");
        return (
          node.name === "FencedCode" &&
          Boolean(info && diagramLanguage(state.sliceDoc(info.from, info.to)))
        );
      },
      // Clicks stay with the diagram; the Edit button reveals its source.
      widget: (block) => new MarkdownBlock(block, ctx.render, FENCED_PREVIEW),
    }),
  );
}

function registerDiagramFences(ctx: Context, renderer: DiagramRenderer): void {
  ctx.on("render/fence", (fence, pass) => {
    if (!diagramLanguage(fence.language)) {
      return undefined;
    }
    renderer.render(fence, pass);
    return true;
  });
}
