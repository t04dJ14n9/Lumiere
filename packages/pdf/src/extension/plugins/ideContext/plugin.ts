import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs/promises";
const { readdir: readTempDir } = fs;
import * as fssync from "node:fs";
import type { Plugin } from "@workshop/core";
import type {} from "../services";
import manifest from "./manifest";
import { IDE_CONTEXT_COMMAND_IDS } from "../../../shared/command-ids";
import {
  buildPdfIdeContextPacketWithRegion,
  viewedPages,
} from "../../ide-context-adapter";
import {
  copyIdeContext,
  sendIdeContext,
  type SendIdeContextDeps,
} from "./delivery";
import { makePrivateFolder } from "./private-folder";
import {
  createVsCodeIdeContextHost,
  ideContextFolderName,
  publishIdeContextTemp,
  renewLeaseAtomic,
  type TempFs,
  type IdeContextTargetSetting,
} from "@workshop/agents/ide-context";
import type { AgentTargetSetting } from "../../../shared/agent-target";
import type { PdfPanels } from "../pdf/panels";
import type { RegionSnapshots } from "../pdfRegions/region-snapshots";

const nodeTempFs: TempFs = {
  // Only ever the packet folder, in the shared temp folder: it must be ours.
  mkdir: (p) => makePrivateFolder(p),
  writeFile: (p, data, o) => fs.writeFile(p, data, { mode: o?.mode }),
  rename: (a, b) => fs.rename(a, b),
  readFile: (p) => fs.readFile(p),
  unlink: (p) => fs.unlink(p),
  listNames: (p) => readTempDir(p),
  stat: async (p) => {
    const s = await fs.stat(p);
    return {
      mtimeMs: s.mtimeMs,
      size: s.size,
      isFile: () => s.isFile(),
      isDirectory: () => s.isDirectory(),
    };
  },
  renameSync: (a, b) => fssync.renameSync(a, b),
};

export const ideContextPlugin: Plugin = {
  name: manifest.id,
  inject: {
    required: ["pdfPanels"],
    optional: ["regionSnapshots", "pdfHandoff"],
  },
  apply(ctx) {
    const panels = ctx.pdfPanels;
    const packet = () => activePacket(panels, ctx.regionSnapshots);
    ctx.own(
      vscode.commands.registerCommand(
        IDE_CONTEXT_COMMAND_IDS.copy,
        async () => {
          const active = await packet();
          if (active) {
            await copyIdeContext(active, writeClipboard, inform);
          }
        },
      ),
      "command",
    );
    ctx.own(
      vscode.commands.registerCommand(
        IDE_CONTEXT_COMMAND_IDS.send,
        async () => {
          const active = await packet();
          if (active) {
            await sendIdeContext(active, {
              ...(await sendDeps()),
              isLive: () => ctx.isLive,
            });
          }
        },
      ),
      "command",
    );
  },
};

/**
 * The IDE context of the active PDF and its selection; warns without one.
 * A region's snapshot is saved (or marked recently used) in the region
 * image cache, as the agent bridge does, and its path goes in the packet.
 */
async function activePacket(
  panels: PdfPanels,
  regions: RegionSnapshots | undefined,
) {
  const panel = panels.active;
  if (!panel) {
    void vscode.window.showWarningMessage(t("Open a PDF first"));
    return undefined;
  }
  const selected = panel.selectionSnapshot() ?? undefined;
  const saveRegionImage =
    regions &&
    (async () =>
      (await regions.save(panel, selected, { notify: true }))?.fsPath);
  return buildPdfIdeContextPacketWithRegion(
    {
      uri: panel.uri.toString(),
      selection: selected?.selection,
      ...viewedPages(panel.view),
      ...(selected ? { sourceSha256: selected.sha256 } : {}),
      host: createVsCodeIdeContextHost(vscode),
    },
    saveRegionImage,
  );
}

async function writeClipboard(text: string): Promise<void> {
  await vscode.env.clipboard.writeText(text);
}

function inform(message: string): void {
  void vscode.window.showInformationMessage(message);
}

/** Send IDE Context's target setting and its VS Code side. */
async function sendDeps(): Promise<SendIdeContextDeps> {
  const setting = vscode.workspace
    .getConfiguration("vscodian.pdf")
    .get<AgentTargetSetting>("copyLinkForAgent.target", "auto");
  return {
    setting: setting as IdeContextTargetSetting,
    commands: new Set(await vscode.commands.getCommands(true)),
    clipboardWrite: writeClipboard,
    executeCommand: async (id, ...args) =>
      vscode.commands.executeCommand(id, ...args),
    showQuickPick: async (items) => {
      const pick = await vscode.window.showQuickPick(
        items.map((item) => ({ label: item.label, id: item.id })),
        { title: t("Send IDE Context to…") },
      );
      return pick?.id;
    },
    inform,
    publishTemp: publishIdeContextTemp,
    renewLease: renewLeaseAtomic,
    tempFs: nodeTempFs,
    tempDir: path.join(os.tmpdir(), ideContextFolderName(process.getuid?.())),
    owner: "pdfWorkshop",
  };
}
