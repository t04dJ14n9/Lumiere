import type { Context, Infer, Plugin } from "@workshop/core";
import { ZoomStore } from "../../shared/zoom-store";
import type {} from "../editor/api";
import type {} from "../livePreview/api";
import type {} from "../render/api";
import { protocol as links } from "../links/protocol";
import {
  FENCED_PREVIEW,
  MarkdownBlock,
} from "../../webview/ui/markdown-widget";
import { ZoomWheel } from "../../webview/ui/zoom-wheel";
import { diagramSelection } from "./diagram-selection";
import { bindDiagramZoom } from "./diagram-zoom";
import { config } from "./manifest";
import { DiagramRenderer } from "./renderer";
import { diagramSourceSelection, projectDiagramSelection } from "./selection";
import { watchMermaidTheme } from "./theme";

export function diagramLanguage(info: string): boolean {
  return info.trim().split(/\s+/)[0]?.toLowerCase() === "mermaid";
}
/** What each started plugin zooms with: the note's zooms and the wheel that reaches them. */
interface DiagramZooms {
  store: ZoomStore;
  wheel: ZoomWheel;
}

const zooms = new WeakMap<Context, DiagramZooms>();

export const diagramsWebview: Plugin<Infer<typeof config>> = {
  name: "diagrams",
  config,
  inject: { required: ["livePreview", "render", "editor"], optional: ["rpc"] },
  // A new default reaches the diagrams the reader has not zoomed; the zooms
  // they have made stay, so a change of setting restarts nothing.
  reconfigure(ctx, options) {
    const started = zooms.get(ctx);
    if (!started) {
      return false;
    }
    started.store.setDefault(options.zoom);
    return true;
  },
  apply(ctx, options) {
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
    const started = {
      store: new ZoomStore(options.zoom),
      wheel: new ZoomWheel(),
    };
    zooms.set(ctx, started);
    ctx.effect(() => () => {
      zooms.delete(ctx);
    });
    ctx.effect(() => started.wheel.listen(ctx.editor.view.dom));
    registerDiagramBlocks(ctx);
    registerDiagramFences(ctx, renderer, started);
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

function registerDiagramFences(
  ctx: Context,
  renderer: DiagramRenderer,
  { store, wheel }: DiagramZooms,
): void {
  ctx.on("render/fence", (fence, pass) => {
    if (!diagramLanguage(fence.language)) {
      return undefined;
    }
    renderer.render(fence, pass, (signal) =>
      bindDiagramZoom({
        host: fence.element,
        source: fence.source,
        store,
        wheel,
        measure: pass.measure,
        signal,
      }),
    );
    return true;
  });
}
