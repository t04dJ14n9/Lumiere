import { getSyncedVersion } from "@codemirror/collab";
import type { EditorView } from "@codemirror/view";
import type { Context } from "@workshop/core";
import type {} from "../document/api";
import { projectedRange } from "./capture-range";
import { protocol } from "./protocol";

export function registerSelectionCapture(ctx: Context, view: EditorView): void {
  const projected = (params: { project?: boolean }) =>
    projectedRange(
      params,
      () => ctx.bail("editor/projectSelection"),
      () => ctx.bail("editor/projectDiagramSelection"),
    );
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "captureCursor", async (params) => {
      await ctx.document.flush();
      return {
        head: projected(params)?.to ?? view.state.selection.main.head,
        version: getSyncedVersion(view.state),
      };
    }),
  );
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "captureSelection", async (params) => {
      await ctx.document.flush();
      const { from, to } = projected(params) ?? view.state.selection.main;
      return {
        from,
        to,
        version: getSyncedVersion(view.state),
        text: view.state.sliceDoc(from, to),
      };
    }),
  );
}
