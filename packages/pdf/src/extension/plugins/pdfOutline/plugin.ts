import type { Plugin } from "@workshop/core";
import type {} from "../services";
import manifest from "./manifest";
import { registerOutlineView } from "./outline-view";

/** The Outline view's PDF rows. */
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
  },
};
