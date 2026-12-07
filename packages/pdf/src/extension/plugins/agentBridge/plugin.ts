import * as vscode from "vscode";
import type { Plugin } from "@workshop/core";
import type {} from "../services";
import { AGENT_BRIDGE_COMMAND_IDS } from "../../../shared/command-ids";
import type { PdfTextReader } from "../../pdf-text/reader";
import { createPdfTextReader } from "../../pdf-text/vscode";
import { PdfEnvelopePublisher } from "./envelope";
import { AgentHandoff } from "./handoff";
import { LastPdf } from "./last-pdf";
import manifest from "./manifest";
import { registerAgentBridge } from "./mcp/controller";

/**
 * Everything that hands a selection to an agent: Copy Link for Agent (the
 * webview context-menu command), the `handoff` service behind it, and the
 * local MCP server for trusted workspaces.
 *
 * Naming: the plugin is `agentBridge`, its service is `AgentHandoff`, and its
 * clipboard command is `copyLinkForAgent`; Lumiere uses the same
 * names. `vscodeEmbedPdf.bridge.envelope` is the Workbench v1 selection
 * envelope (docs/bridge-envelope.md), separate from that clipboard text.
 */
export const agentBridgePlugin: Plugin = {
  name: manifest.id,
  inject: {
    required: [
      "pdfPanels",
      "pdfBacklinkIndex",
      "extensionContext",
      "outputChannel",
    ],
    optional: ["regionSnapshots", "noteSelections"],
  },
  provides: ["pdfHandoff"],
  apply(ctx) {
    const panels = ctx.pdfPanels;
    const context = ctx.extensionContext;
    const handoff = new AgentHandoff(() => ctx.regionSnapshots);
    const lastPdf = ctx.own(new LastPdf(panels), "last pdf");
    const envelopes = new PdfEnvelopePublisher(handoff, {
      panel: () => lastPdf.panel,
    });
    ctx.own(
      vscode.commands.registerCommand(
        AGENT_BRIDGE_COMMAND_IDS.copyLinkForAgent,
        async () => {
          const panel = panels.active;
          if (!panel) {
            return undefined;
          }
          // From the context menu the command can beat the viewer's report.
          await panel.ensureSelection();
          return handoff.copyLinkForAgent(panel);
        },
      ),
      "command",
    );
    ctx.own(
      vscode.commands.registerCommand(AGENT_BRIDGE_COMMAND_IDS.envelope, () => {
        return envelopes.publish();
      }),
      "command",
    );
    ctx.own(
      panels.handle("copyLinkForAgent", (panel) =>
        handoff.copyLinkForAgent(panel),
      ),
      "message handler",
    );
    let text: PdfTextReader | undefined;
    ctx.own(
      registerAgentBridge({
        extensionUri: context.extensionUri,
        globalStorageUri: context.globalStorageUri,
        globalState: context.globalState,
        isActivated: () => context.extension.isActive,
        deps: {
          panels,
          lastPdf,
          handoff,
          backlinks: ctx.pdfBacklinkIndex,
          // Made by the first tool call that reads PDF text, so a session
          // that never asks pays for nothing (PDFium starts then too). The
          // tools take `deps` whole: copying it would run this at once.
          get text() {
            return (text ??= ctx.own(
              createPdfTextReader(context, ctx.outputChannel),
              "pdf text reader",
            ));
          },
          ...(ctx.noteSelections && { notes: ctx.noteSelections }),
        },
        log: ctx.outputChannel,
      }),
      "mcp controller",
    );
    ctx.provide("pdfHandoff", handoff);
  },
};
