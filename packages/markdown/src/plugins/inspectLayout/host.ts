import type { Context, Disposer, Plugin } from "@workshop/core";
import type {} from "../editor/api";
import type { PanelPort } from "../../shared/host";
import type { InspectLayout } from "./api";
import { createInspectLayout } from "./layout";
import { rpcMeter } from "./meter";
import { protocol } from "./protocol";

/**
 * The window's one record of what Inspect views closed (layout.ts), shared
 * by every note panel and by the vault graph, which reaches it through the
 * `inspectLayout` service. A note's webview tells this half when its first
 * Inspect view opens and its last closes; the graph's session reports its own.
 * Window-level, not per panel: panels are separate plugin trees, and the
 * parts of the window are one.
 */
export const inspectLayoutHost: Plugin = {
  name: "inspectLayout",
  inject: { required: ["editors", "hostCommands"] },
  provides: ["inspectLayout"],
  apply(ctx) {
    const layout = createInspectLayout({
      run: (command) => ctx.hostCommands.execute(command),
      warn: (message, error) => ctx.logger.warn(message, error),
    });
    ctx.effect(() => () => layout.dispose());
    ctx.provide("inspectLayout", layout);
    servePanels(ctx, layout);
  },
};

/** Each note panel's view, by panel: a panel has one open at a time. */
function servePanels(ctx: Context, layout: InspectLayout): void {
  const finishes = new Map<string, () => void>();
  const handlers = new Map<string, Disposer[]>();
  const finish = (id: string) => {
    finishes.get(id)?.();
    finishes.delete(id);
  };
  const register = (id: string) => {
    const panel = ctx.editors.all().find((candidate) => candidate.id === id);
    if (!panel || handlers.has(id)) {
      return;
    }
    handlers.set(id, [
      panel.rpc.on(protocol, "opened", () => {
        if (!finishes.has(id)) {
          finishes.set(id, layout.open(rpcMeter(panel.rpc)));
        }
      }),
      panel.rpc.on(protocol, "closed", () => finish(id)),
    ]);
  };
  const forget = (panel: PanelPort) => {
    finish(panel.id);
    for (const stop of handlers.get(panel.id) ?? []) {
      void stop();
    }
    handlers.delete(panel.id);
  };
  ctx.on("editor/opened", (panel) => register(panel.id));
  ctx.on("editor/closed", forget);
  // A webview that starts over has lost its dialog without saying so.
  ctx.on("editor/ready", (panel) => finish(panel.id));
  ctx.effect(() => () => {
    for (const id of [...finishes.keys()]) {
      finish(id);
    }
    for (const stops of handlers.values()) {
      for (const stop of stops) {
        void stop();
      }
    }
    handlers.clear();
  });
  for (const panel of ctx.editors.all()) {
    register(panel.id);
  }
}
