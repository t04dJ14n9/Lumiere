import { getSyncedVersion } from "@codemirror/collab";
import type { EditorView } from "@codemirror/view";
import type { Context } from "@workshop/core";
import type {} from "../document/api";
import {
  resolveCapturedHead,
  resolveCapturedRange,
  shouldProjectCapture,
} from "./capture-range";
import { protocol } from "./protocol";

export function registerSelectionCapture(ctx: Context, view: EditorView): void {
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "captureCursor", async (params) => {
      await ctx.document.flush();
      const project = shouldProjectCapture(params);
      const projected = project
        ? ctx.bail("editor/projectSelection")
        : undefined;
      return {
        head: resolveCapturedHead(
          view.state.selection.main.head,
          projected,
          project,
        ),
        version: getSyncedVersion(view.state),
      };
    }),
  );
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "captureSelection", async (params) => {
      await ctx.document.flush();
      const project = shouldProjectCapture(params);
      const { from, to } = resolveCapturedRange(
        view.state.selection.main,
        project ? ctx.bail("editor/projectSelection") : undefined,
        project,
      );
      return {
        from,
        to,
        version: getSyncedVersion(view.state),
        text: view.state.sliceDoc(from, to),
      };
    }),
  );
}
