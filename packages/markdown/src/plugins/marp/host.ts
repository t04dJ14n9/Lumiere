import type { Context, Disposer, Plugin } from "@workshop/core";
import { isMarpDocument } from "../../markdown/marp";
import { registerReportedCommands } from "../../shared/reported-command";
import { contributionId } from "../../shared/setting-schema";
import type { HostDocument } from "../../shared/host";
import { asString } from "../../shared/values";
import type { PanelPort } from "../../shared/host";
import {
  MARP_EXTENSION,
  exportDeck,
  keepDeck,
  previewDeck,
  redirectToTextEditor,
  toggleMarp,
} from "./actions";
import type { MarpActions } from "./actions";
import { t } from "@workshop/l10n";

/** Detects Marp decks and bridges preview and export. It does not render themes. */
export const marpHost: Plugin = {
  name: "marp",
  inject: {
    required: [
      "hostDocuments",
      "hostCommands",
      "clipboard",
      "dialogs",
      "settings",
      "workspace",
      "storage",
      "extensions",
      "activeEditor",
    ],
    optional: ["editors"],
  },
  apply(ctx) {
    const effect = (setup: () => Disposer) => {
      ctx.effect(setup);
    };
    const report = (message: string) => ctx.dialogs.error(message);
    registerReportedCommands(effect, ctx.hostCommands, report, [
      { id: contributionId("marp.preview"), run: () => previewActive(ctx) },
      { id: contributionId("marp.export"), run: () => exportActive(ctx) },
      { id: contributionId("marp.toggle"), run: () => toggleActive(ctx) },
      {
        id: contributionId("marp.keepInWorkshop"),
        run: () => keepActive(ctx),
      },
    ]);
    ctx.on("editor/opened", (panel) => {
      consider(ctx, panel);
    });
    ctx.on("editor/activeChanged", () => {
      publishMarp(ctx);
    });
    ctx.effect(() => ctx.activeEditor.onNoteChanged(() => publishMarp(ctx)));
    ctx.effect(() => ctx.hostDocuments.onChange(() => publishMarp(ctx)));
    // Captured while live: teardown runs after this context is disposed.
    const commands = ctx.hostCommands;
    ctx.effect(() => async () => {
      await commands.execute("setContext", contributionId("isMarp"), false);
    });
    publishMarp(ctx);
  },
};

function consider(ctx: Context, panel: PanelPort): void {
  const note = noteFrom(panel);
  publishMarp(ctx);
  if (!note) {
    return;
  }
  const mode = ctx.settings.get("marp.open", "workbench", note.uri);
  if (
    !redirectToTextEditor({
      mode,
      text: note.text,
      uri: note.uri,
      storage: ctx.storage,
    })
  ) {
    return;
  }
  void ctx.hostCommands
    .execute("vscode.openWith", note.uri, "default")
    .catch((error: unknown) => {
      ctx.dialogs.error(
        error instanceof Error
          ? error.message
          : t("Could not open the text editor."),
      );
    });
}

function publishMarp(ctx: Context): void {
  const text = activeText(ctx);
  const isMarp = typeof text === "string" && isMarpDocument(text);
  void ctx.hostCommands
    .execute("setContext", contributionId("isMarp"), isMarp)
    .catch(() => undefined);
}

async function previewActive(ctx: Context): Promise<void> {
  const note = await resolveActiveNote(ctx);
  if (!note) {
    ctx.dialogs.error(t("Open a Markdown note to preview it."));
    return;
  }
  await previewDeck(actions(ctx), note.uri);
}

async function exportActive(ctx: Context): Promise<void> {
  const note = await resolveActiveNote(ctx);
  if (!note) {
    ctx.dialogs.error(t("Open a Marp deck to export it."));
    return;
  }
  await exportDeck(actions(ctx), note.uri);
}

async function toggleActive(ctx: Context): Promise<void> {
  const note = await resolveActiveNote(ctx);
  if (!note) {
    ctx.dialogs.error(t("Open a Markdown note to toggle Marp."));
    return;
  }
  await toggleMarp(actions(ctx), note.document);
}

async function keepActive(ctx: Context): Promise<void> {
  const note = await resolveActiveNote(ctx);
  if (!note) {
    ctx.dialogs.error(t("Open a Marp deck to keep it in VSCodian."));
    return;
  }
  await keepDeck(actions(ctx), note.uri);
}

function actions(ctx: Context): MarpActions {
  const { workspace, storage } = ctx;
  return {
    storage,
    closeSiblingTabs: (uri, keep) =>
      ctx.activeEditor.closeSiblingTabs(uri, keep),
    execute: (id, ...args) => ctx.hostCommands.execute(id, ...args),
    reveal: (uri) => workspace.revealTextEditor(uri),
    apply: (document, edits) => ctx.hostDocuments.apply(document, edits),
    ask: (message, choices) => ask(ctx, message, choices),
    clipboardWrite: (text) => ctx.clipboard.write(text),
    inform: (message) => ctx.dialogs.inform(message),
    error: (message) => ctx.dialogs.error(message),
    trusted: () => ctx.workspace.isTrusted(),
    marpInstalled: () => ctx.extensions.isInstalled(MARP_EXTENSION) === true,
  };
}

function ask(
  ctx: Context,
  message: string,
  choices: readonly string[],
): Promise<string | undefined> {
  return ctx.dialogs.ask(message, choices);
}

interface OpenMarpNote {
  readonly uri: string;
  readonly text: string;
  readonly document: HostDocument;
}

/**
 * The note in the active VSCodian panel, or the active tab when that tab is
 * VS Code's text editor. Keep has to work in the latter: `marp.open` =
 * `textEditor` sends a deck there before a VSCodian panel can stay open.
 */
async function resolveActiveNote(
  ctx: Context,
): Promise<OpenMarpNote | undefined> {
  const fromPanel = noteFrom(ctx.editors?.active());
  if (fromPanel) {
    return fromPanel;
  }
  const uri = ctx.activeEditor.note();
  if (!uri) {
    return undefined;
  }
  const document = await ctx.hostDocuments.open(uri);
  const text = document.getText();
  const documentUri = asString(document.uri) || uri;
  if (typeof text !== "string") {
    return undefined;
  }
  return { uri: documentUri, text, document };
}

function activeText(ctx: Context): string | undefined {
  const fromPanel = noteFrom(ctx.editors?.active());
  if (fromPanel) {
    return fromPanel.text;
  }
  const uri = ctx.activeEditor.note();
  if (!uri) {
    return undefined;
  }
  return ctx.hostDocuments.text(uri) ?? ctx.activeEditor.textEditor(uri)?.text;
}

function noteFrom(panel: PanelPort | undefined): OpenMarpNote | undefined {
  if (!panel || typeof panel.document?.getText !== "function") {
    return undefined;
  }
  const text = panel.document.getText();
  const uri = asString(panel.document.uri);
  if (!uri || typeof text !== "string") {
    return undefined;
  }
  return { uri, text, document: panel.document };
}
