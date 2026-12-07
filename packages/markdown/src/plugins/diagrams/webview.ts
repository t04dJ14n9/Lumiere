import type { Context, Infer, Plugin } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../livePreview/api";
import type {} from "../render/api";
import { protocol as links } from "../links/protocol";
import {
  FENCED_PREVIEW,
  MarkdownBlock,
} from "../../webview/ui/markdown-widget";
import { diagramSelection } from "./diagram-selection";
import { config } from "./manifest";
import { InlineDiagrams } from "./inline-diagrams";
import { inspectorMenuStamp } from "./inspected-menu";
import { projectDiagramOrInspectorSelection } from "./inspected-selection";
import { diagramSourceSelection } from "./selection";
import { watchMermaidTheme } from "./theme";
import { createMermaidTrust } from "./trust";

export function diagramLanguage(info: string): boolean {
  return info.trim().split(/\s+/)[0]?.toLowerCase() === "mermaid";
}
const renderers = new WeakMap<Context, InlineDiagrams>();

export const diagramsWebview: Plugin<Infer<typeof config>> = {
  name: "diagrams",
  config,
  inject: { required: ["livePreview", "render", "editor"], optional: ["rpc"] },
  // A new default reaches the diagrams the reader has not zoomed; the zooms
  // they have made stay, so a change of setting restarts nothing.
  reconfigure(ctx, options) {
    const started = renderers.get(ctx);
    if (!started) {
      return false;
    }
    started.setDefault(options.zoom);
    return true;
  },
  apply(ctx, options) {
    const renderer = new InlineDiagrams(
      ctx.logger,
      createMermaidTrust({
        workspaceTrusted: ctx.render.trusted === true,
        workspace: ctx.render.workspace ?? "",
        documentUri: ctx.editor.source,
      }),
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
    renderers.set(ctx, renderer);
    if (options.zoom !== 100) {
      renderer.setDefault(options.zoom);
    }
    ctx.effect(() => () => {
      renderers.delete(ctx);
      renderer.dispose();
    });
    ctx.effect(() => watchMermaidTheme(() => ctx.emit("render/changed")));
    ctx.effect(() => ctx.editor.extend(diagramSelection()));
    ctx.effect(() => ctx.editor.extend(diagramSourceSelection()));
    ctx.effect(() => ctx.editor.extend(inspectorMenuStamp()));
    registerDiagramBlocks(ctx, renderer);
    registerDiagramFences(ctx, renderer);
    // Copy link to this and agent captures on text selected in a
    // rendered diagram get the label's source, not CodeMirror's caret;
    // with the lightbox open, the one it shows (its text, else its whole
    // fence). The mapping is remembered if the command palette or a CodeMirror
    // update clears the typographic DOM selection. Writers such as
    // Insert Template opt out of this projection, and it is not
    // `editor/projectSelection`, which other readers (paste) also call.
    ctx.on("editor/projectDiagramSelection", () =>
      projectDiagramOrInspectorSelection(ctx.editor.view),
    );
  },
};

function registerDiagramBlocks(ctx: Context, renderer: InlineDiagrams): void {
  ctx.effect(() =>
    ctx.livePreview.block({
      kind: "diagram",
      actions: {
        selector:
          '.hybrid-diagram, pre[data-fence="mermaid"], .nested-diagram-inspect',
        prepare: (shell) => renderer.prepare(shell, ctx.editor.view.dom),
      },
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

function registerDiagramFences(ctx: Context, renderer: InlineDiagrams): void {
  ctx.on("render/fence", (fence, pass) => {
    if (!diagramLanguage(fence.language)) {
      return undefined;
    }
    renderer.render(fence, pass);
    return true;
  });
}
