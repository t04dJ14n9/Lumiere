import type { Context, Plugin } from "@workshop/core";
import {
  MARKDOWN_BRIDGE_COMMAND,
  PDF_BRIDGE_COMMAND,
} from "../../shared/bridge/envelope";
import { contributionId } from "../../shared/setting-schema";
import type { HostServices } from "../../shared/host";
import type { EditorPanel, SourceSelection } from "../editor/api";
import type { BridgeCapture, MarkdownHandoff } from "./api";
import { envelopeFromPdf, handoffFromSelection } from "./capture";
import { t } from "@workshop/l10n";

export const bridgeHost: Plugin = {
  name: "bridge",
  inject: {
    required: [
      "hostDocuments",
      "hostCommands",
      "clipboard",
      "dialogs",
      "workspace",
      "agentHost",
    ],
    optional: ["editors", "selections"],
  },
  provides: ["bridgeCapture"],
  apply(ctx) {
    const capture: BridgeCapture = {
      markdownSelection: () => markdownSelection(ctx),
      activeSelection: () => activeSelection(ctx),
    };
    ctx.provide("bridgeCapture", capture);
    command(ctx, contributionId("bridge.copyEnvelope"), () =>
      copyEnvelope(ctx),
    );
    command(ctx, MARKDOWN_BRIDGE_COMMAND, () => activeSelection(ctx));
  },
};

async function markdownSelection(
  ctx: Context,
): Promise<MarkdownHandoff | undefined> {
  const panel = activePanel(ctx);
  if (!panel || !ctx.selections) {
    return undefined;
  }
  const selection = await ctx.selections
    .capture(panel.id)
    .catch(() => undefined);
  if (!ctx.isLive || !isSelection(selection)) {
    return undefined;
  }
  try {
    return handoffFromSelection({
      uri: panel.document.uri,
      viewId: panel.id,
      selection,
      documentText: panel.document.getText(),
      roots: roots(ctx),
      capturedAt: new Date().toISOString(),
      fingerprint: (text) => ctx.hostDocuments.fingerprint(text),
    });
  } catch (error) {
    ctx.dialogs.error(
      error instanceof Error
        ? error.message
        : t("Could not build the bridge envelope."),
    );
    return undefined;
  }
}

async function activeSelection(
  ctx: Context,
): Promise<MarkdownHandoff["envelope"] | undefined> {
  const markdown = await markdownSelection(ctx);
  if (markdown) {
    return markdown.envelope;
  }
  return ctx.isLive ? pdfEnvelope(ctx) : undefined;
}

async function copyEnvelope(ctx: Context): Promise<void> {
  const envelope = await activeSelection(ctx);
  if (!ctx.isLive) {
    return;
  }
  const { dialogs, clipboard } = ctx;
  if (!envelope) {
    dialogs.error(
      t("No selection to copy. Select text in a note or a PDF first."),
    );
    return;
  }
  await clipboard.write(JSON.stringify(envelope, null, 2));
  dialogs.inform(t("Copied the bridge envelope. No agent was started."));
}

async function pdfEnvelope(
  host: HostServices,
): Promise<MarkdownHandoff["envelope"] | undefined> {
  const { agentHost, hostCommands } = host;
  const known = await agentHost.environment().catch(() => undefined);
  if (known?.commands && !known.commands.has(PDF_BRIDGE_COMMAND)) {
    return undefined;
  }
  try {
    return envelopeFromPdf(await hostCommands.execute(PDF_BRIDGE_COMMAND));
  } catch {
    return undefined;
  }
}

function activePanel(ctx: Context): EditorPanel | undefined {
  const panel = ctx.editors?.active();
  if (!panel || typeof panel.document?.getText !== "function") {
    return undefined;
  }
  return panel;
}

function isSelection(value: unknown): value is SourceSelection {
  if (!value || typeof value !== "object") {
    return false;
  }
  const selection = value as SourceSelection;
  return (
    typeof selection.text === "string" &&
    typeof selection.startLine === "number" &&
    typeof selection.endLine === "number"
  );
}

function roots(host: HostServices): readonly string[] {
  const listed = host.workspace.folders();
  if (!Array.isArray(listed)) {
    return [];
  }
  return listed.filter((item): item is string => typeof item === "string");
}

function command(
  ctx: Context,
  id: string,
  run: (...args: unknown[]) => unknown,
): void {
  const { hostCommands, dialogs } = ctx;
  ctx.effect(() =>
    hostCommands.register(id, async (...args) => {
      try {
        return await run(...args);
      } catch (error) {
        dialogs.error(
          error instanceof Error ? error.message : t("Command failed"),
        );
        return undefined;
      }
    }),
  );
}
