import type { Context, Plugin } from "@workshop/core";
import type { Selections } from "../editor/api";
import { RpcError } from "../../shared/rpc/lifecycle";
import { contributionId } from "../../shared/setting-schema";
import { buildMwIdeContextPacket } from "./adapter";
import { copyIdeContext, sendIdeContext } from "./delivery";
import {
  publishIdeContextTemp,
  renewLeaseAtomic,
} from "@workshop/agents/ide-context";
import { t } from "@workshop/l10n";

export const ideContextHost: Plugin = {
  name: "ideContext",
  inject: {
    required: [
      "editors",
      "selections",
      "hostCommands",
      "clipboard",
      "dialogs",
      "agentHost",
    ],
  },
  apply(ctx) {
    // Captured while live: the context-key reset runs after it is disposed.
    const commands = ctx.hostCommands;
    // Window plugin: editor registerActiveContexts does not cover us.
    const contextReady = commands
      .execute("setContext", contributionId("plugin.ideContext"), true)
      .catch((error) =>
        ctx.logger.warn("ideContext command context failed", error),
      );
    ctx.effect(() => async () => {
      await contextReady;
      await commands.execute(
        "setContext",
        contributionId("plugin.ideContext"),
        undefined,
      );
    });
    ctx.effect(() =>
      commands.register(contributionId("ideContext.copy"), () => runCopy(ctx)),
    );
    ctx.effect(() =>
      commands.register(contributionId("ideContext.send"), () => runSend(ctx)),
    );
  },
};

async function gatherInput(ctx: Context) {
  const panel = ctx.editors.active();
  if (!panel) {
    ctx.dialogs.inform(t("Open a VSCodian note first"));
    return undefined;
  }
  const host = ctx.agentHost.ideContextHost();
  const selection = await captureSelection(ctx.selections, panel.id);
  return {
    uri: panel.document.uri,
    editorKind: "livePreview" as const,
    panelId: panel.id,
    ...(selection ? { selection } : {}),
    host,
  };
}

async function captureSelection(selections: Selections, id: string) {
  try {
    return await selections.capture(id);
  } catch (error) {
    if (!(error instanceof RpcError && error.code === "StaleSelection")) {
      throw error;
    }
    const retry = await selections.capture(id);
    if (!retry) {
      throw error;
    }
    return retry;
  }
}

async function runCopy(ctx: Context): Promise<void> {
  const { clipboard, dialogs } = ctx;
  const input = await gatherInput(ctx);
  if (!ctx.isLive || !input) {
    return;
  }
  const packet = buildMwIdeContextPacket(input);
  await copyIdeContext(
    packet,
    (text) => clipboard.write(text),
    (m) => dialogs.inform(m),
  );
}

async function runSend(ctx: Context): Promise<void> {
  const { agentHost, clipboard, dialogs, hostCommands } = ctx;
  const input = await gatherInput(ctx);
  if (!ctx.isLive || !input) {
    return;
  }
  const packet = buildMwIdeContextPacket(input);
  const environment = await agentHost.environment();
  if (!ctx.isLive) {
    return;
  }
  await sendIdeContext(packet, {
    isLive: () => ctx.isLive,
    setting: environment.target,
    commands: environment.commands,
    clipboardWrite: (text) => clipboard.write(text),
    executeCommand: (id, ...args) => hostCommands.execute(id, ...args),
    showQuickPick: async (items) => {
      const labels = items.map((i) => i.label);
      const choice = await dialogs.ask(t("Send IDE Context to…"), labels);
      if (!choice) {
        return undefined;
      }
      return items.find((i) => i.label === choice)?.id;
    },
    inform: (m) => dialogs.inform(m),
    publishTemp: publishIdeContextTemp,
    renewLease: renewLeaseAtomic,
    tempFs: agentHost.ideContextTemp.fs,
    tempDir: agentHost.ideContextTemp.dir,
    tempFileUri: agentHost.ideContextTemp.fileUri,
    owner: "markdownWorkshop",
  });
}
