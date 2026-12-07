import type { Context } from "@workshop/core";
import type { DiffPanel, DiffSide } from "../../shared/git";
import { applySideLabels, sideLabel } from "./labels";

/** One side's text; a side that cannot be read is an error, not empty. */
export async function readSide(ctx: Context, uri: string): Promise<DiffSide> {
  let text = ctx.hostDocuments.text(uri);
  if (text === undefined) {
    const document = await ctx.hostDocuments.open(uri);
    if (!document) {
      throw new Error(`${sideLabel(uri)} is not available`);
    }
    text = document.getText();
  }
  return { uri, label: sideLabel(uri), text: text.replace(/\r\n?/g, "\n") };
}

/** Follow edits in 250 ms windows and serialize reads so updates stay in order. */
export function watchDiffChanges(args: {
  ctx: Context;
  comparison: { original: string; modified: string };
  listen: (onChange: () => void) => void;
  panel: DiffPanel;
  active: () => boolean;
}): void {
  const { ctx, comparison, listen, panel, active } = args;
  const { original, modified } = comparison;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  panel.onDispose(() => clearTimeout(timer));
  listen(schedule);
  function schedule() {
    pending = true;
    if (timer === undefined && active()) {
      timer = setTimeout(() => void refresh(), 250);
    }
  }
  async function refresh() {
    pending = false;
    try {
      const [left, right] = await Promise.all([
        readSide(ctx, original),
        readSide(ctx, modified),
      ]);
      if (active() && !pending) {
        const labeled = applySideLabels(original, modified, left, right);
        panel.update(labeled.left, labeled.right);
      }
    } catch (error) {
      if (active() && !pending) {
        ctx.logger.warn("Could not refresh the diff", error);
      }
    } finally {
      if (pending && active()) {
        void refresh();
      } else {
        timer = undefined;
      }
    }
  }
}
