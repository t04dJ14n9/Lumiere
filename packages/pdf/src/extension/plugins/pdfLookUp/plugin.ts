import * as vscode from "vscode";
import { lookUpEnabled, lookUpUrl } from "../../../shared/look-up";
import type { Plugin } from "@workshop/core";
import type {} from "../services";
import { LOOK_UP_COMMAND_IDS } from "../../../shared/command-ids";
import type { PdfPanel } from "../pdf/panel";
import manifest from "./manifest";

const SETTING = "vscodian.pdf.lookUp.enabled";

/**
 * macOS Look Up for PDFs (a force click on a word, or Look Up in the context
 * menu). The viewer finds the word; this plugin opens it in the Dictionary
 * app. It does nothing with `vscodian.pdf.lookUp.enabled` off, or when neither
 * the viewer nor the extension host runs on macOS (see `lookUpEnabled`: in a
 * remote window the viewer is on the Mac and the host is not), and stopping
 * the plugin turns the viewers' side off again.
 *
 * The viewer is untrusted. Whatever it says about its OS, the only thing
 * this plugin ever opens is `dict:` plus a word `parseViewerMessage` has
 * checked, built here; a viewer that lies about macOS gets that tried on the
 * machine it runs on, where nothing handles it.
 */
export const pdfLookUpPlugin: Plugin = {
  name: manifest.id,
  inject: { required: ["pdfPanels"] },
  apply(ctx) {
    const panels = ctx.pdfPanels;
    const enabled = (panel: PdfPanel): boolean =>
      lookUpEnabled({
        hostPlatform: process.platform,
        clientIsMac: panel.lookUp.clientIsMac,
        setting: vscode.workspace
          .getConfiguration()
          .get<boolean>(SETTING, true),
      });
    const sync = (panel: PdfPanel): void => panel.lookUp.set(enabled(panel));
    const syncAll = (): void => panels.all.forEach(sync);
    syncAll();
    // A viewer says whether it runs on macOS only once its page is up, after
    // it has opened, and again for each new page.
    ctx.own(panels.onDidOpen(sync), "listener");
    ctx.own(panels.onDidReportClient(sync), "listener");
    ctx.own(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(SETTING)) {
          syncAll();
        }
      }),
      "listener",
    );
    ctx.own(
      panels.handle("lookUp", async (panel, message) => {
        if (message.open && message.word && enabled(panel)) {
          await vscode.env.openExternal(
            vscode.Uri.parse(lookUpUrl(message.word), true),
          );
        }
      }),
      "message handler",
    );
    ctx.own(
      vscode.commands.registerCommand(LOOK_UP_COMMAND_IDS.lookUp, () => {
        const panel = panels.active;
        if (panel && enabled(panel)) {
          panel.lookUp.request();
        }
      }),
      "command",
    );
    ctx.own(
      { dispose: () => panels.all.forEach((panel) => panel.lookUp.set(false)) },
      "viewer switch and context key",
    );
  },
};
