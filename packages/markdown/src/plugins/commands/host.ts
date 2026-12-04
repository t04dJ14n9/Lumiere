import { featureCommands } from "./features";
import type { Manifest } from "../../shared/manifest";
import { contributionId } from "../../shared/setting-schema";
import type { Context, PluginHandle, Plugin, Infer } from "@workshop/core";
import type { EditorPanel } from "../editor/api";
import { protocol, type action as actionSchema } from "./protocol";
import { InspectorLayout } from "./inspector-layout";
import type { HostSettings } from "../../shared/host";
export const commandsHost: Plugin<{ features: readonly Manifest[] }> = {
  name: "commands",
  inject: { required: ["hostCommands", "settings", "editors", "storage"] },
  apply(ctx, config) {
    featureCommands(ctx, config.features);
    registerPanelActions(ctx);
    registerHostPalette(ctx);
  },
};

function registerPanelActions(ctx: Context): void {
  const panels = new Map<string, PluginHandle>();
  const { hostCommands, storage, logger } = ctx;
  const layout = new InspectorLayout({
    execute: (command) => hostCommands.execute(command),
    storage,
    warn: (message, error) => logger.warn(message, error),
  });
  ctx.effect(() => () => layout.close());
  ctx.on("editor/activeChanged", () => layout.recheck());
  ctx.effect(() => ctx.settings.onChange(() => layout.recheck()));
  function bind(panel: EditorPanel): void {
    const fiber = ctx.plugin({
      name: `commands:${panel.id}`,
      apply(owned) {
        owned.effect(() =>
          panel.rpc.handle(protocol, "action", ({ action }) =>
            runPanelAction(ctx, panel, action),
          ),
        );
        owned.effect(() => bindInspector(panel, ctx.settings, layout));
      },
    });
    panels.set(panel.id, fiber);
  }
  ctx.on("editor/opened", (panel) => {
    const editor = ctx.editors.all().find((p) => p.id === panel.id);
    if (editor) {
      bind(editor);
    }
  });
  ctx.on("editor/closed", (panel) => {
    void panels.get(panel.id)?.dispose();
    panels.delete(panel.id);
    void layout.close(panel.id);
  });
  for (const panel of ctx.editors.all()) {
    bind(panel);
  }
}

function bindInspector(
  panel: EditorPanel,
  settings: HostSettings,
  layout: InspectorLayout,
) {
  return panel.rpc.on(protocol, "inspector", ({ open }) => {
    // Do not block subsequent close notifications on a paint in this panel.
    if (!open) {
      void layout.close(panel.id);
      return;
    }
    void layout.open({
      id: panel.id,
      allowed: () =>
        panel.active() &&
        settings.get<boolean>(
          "editor.expandInspector",
          false,
          panel.document.uri,
        ) === true,
      viewport: (token) =>
        panel.rpc.call(protocol, "inspectorViewport", {}, { token }),
    });
  });
}

function registerHostPalette(ctx: Context): void {
  for (const action of [
    "save",
    "undo",
    "redo",
    "close",
    "saveClose",
    "openAsText",
  ] as const) {
    ctx.effect(() =>
      ctx.hostCommands.register(contributionId(action), () =>
        ctx.editors.active()?.rpc.call(protocol, "run", { command: action }),
      ),
    );
  }
}

function runPanelAction(
  ctx: Context,
  panel: EditorPanel,
  action: Infer<typeof actionSchema>,
): Promise<boolean> {
  // Toggle owns its own flush + sibling-tab close (BH-011); invoke the
  // editor-registered host command (no cross-plugin import).
  if (action === "toggleTextEditor") {
    return ctx.hostCommands
      .execute(contributionId("toggleTextEditor"))
      .then(() => true);
  }
  if (action === "quickOpen") {
    return ctx.hostCommands
      .execute("workbench.action.quickOpen")
      .then(() => true);
  }
  return panel.session.withAction(async () => {
    await ctx.serial("document/willSave", panel.session);
    await panel.session.flush(panel.id);
    if (action !== "save" && !panel.active()) {
      throw new Error("The editor lost focus before the command completed.");
    }
    if (action === "save" || action === "saveClose") {
      if (!(await panel.session.save())) {
        throw new Error("The note was not saved.");
      }
    }
    if (action === "undo" || action === "redo") {
      await panel.session.history(action);
    }
    if (action === "openAsText") {
      await ctx.hostCommands.execute(
        "vscode.openWith",
        panel.document.uri,
        "default",
      );
    }
    if (action === "close" || action === "saveClose") {
      if (!panel.active()) {
        throw new Error("Editor no longer active");
      }
      await ctx.hostCommands.execute("workbench.action.closeActiveEditor");
    }
    return true;
  });
}
