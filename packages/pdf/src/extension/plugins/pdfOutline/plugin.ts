import * as vscode from "vscode";
import { OUTLINE_COMMAND_IDS } from "../../../shared/command-ids";
import type { Plugin } from "@workshop/core";
import type {} from "../services";
import manifest from "./manifest";
import { registerOutlineView } from "./outline-view";

/** The Outline view's PDF rows, and the viewer bar's outline button. */
export const pdfOutlinePlugin: Plugin = {
  name: manifest.id,
  inject: {
    required: ["pdfPanels", "pdfSettings", "outputChannel", "outlineHub"],
  },
  apply(ctx) {
    const panels = ctx.pdfPanels;
    ctx.own(
      registerOutlineView(
        panels,
        ctx.pdfSettings,
        ctx.outputChannel,
        ctx.outlineHub,
      ),
      "treeView",
    );
    ctx.own(
      panels.handle("toggleOutline", () =>
        vscode.commands.executeCommand(OUTLINE_COMMAND_IDS.toggleOutline),
      ),
      "message handler",
    );
  },
};
