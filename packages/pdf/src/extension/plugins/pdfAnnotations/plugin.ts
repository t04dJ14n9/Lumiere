import * as path from "node:path";
import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import type { Plugin } from "@workshop/core";
import { VIEW_COMMAND_IDS } from "../../../shared/command-ids";
import { isProtectedPdf, PROTECTED_FOLDERS } from "../../protected-folders";
import type { PdfPanel } from "../pdf/panel";
import { copyRefusal, writeNewCopy } from "./export-copy";
import manifest from "./manifest";
import type {} from "../services";

/**
 * Marks are made and changed from the viewer's context menu, with plain
 * viewer actions (`view-commands.ts`); a mark's note is written in the
 * viewer's own note card.
 *
 * Annotations are kept outside the PDF, never in it (see `annotation-store`).
 * Writing them into a PDF is a command the reader runs: Save Annotations
 * into This PDF (refused in protected folders, such as a vault's sources),
 * or Export Annotated Copy. The panel writes the PDF only when this command
 * asked, and `vscodePdfFiles` refuses protected folders again, so a viewer
 * that sends a PDF on its own changes nothing.
 */
export const pdfAnnotationsPlugin: Plugin = {
  name: manifest.id,
  inject: { required: ["pdfPanels", "extensionContext"] },
  apply(ctx) {
    const panels = ctx.pdfPanels;
    const watch = (panel: PdfPanel): void => {
      let release: () => unknown = () => undefined;
      const subscriptions = vscode.Disposable.from(
        attach(panel),
        panel.webviewPanel.onDidDispose(() => void release()),
      );
      release = ctx.acquire(`panel:${panel.viewId}`, subscriptions);
    };
    for (const panel of panels.all) {
      watch(panel);
    }
    ctx.own(panels.onDidOpen(watch), "open listener");
    ctx.own(
      vscode.commands.registerCommand(
        VIEW_COMMAND_IDS.annotationRetrySave,
        () => panels.active?.postAnnotationRetry(),
      ),
      "retry command",
    );
    ctx.own(
      vscode.commands.registerCommand(
        VIEW_COMMAND_IDS.saveAnnotationsIntoPdf,
        () => panels.active && saveIntoPdf(panels.active),
      ),
      "save into PDF command",
    );
    ctx.own(
      vscode.commands.registerCommand(
        VIEW_COMMAND_IDS.exportAnnotatedCopy,
        () => panels.active?.writeAnnotations("copy"),
      ),
      "export copy command",
    );
  },
};

/** Reload / Keep mine: a confirmed Keep mine still writes; dismiss applies a held reload. */
async function resolveAnnotationConflict(
  panel: PdfPanel,
  payload: Parameters<PdfPanel["keepMine"]>[0],
): Promise<void> {
  const reload = t("Reload");
  const keepMine = t("Keep mine");
  try {
    const choice = await vscode.window.showWarningMessage(
      t("This PDF changed on disk while you were saving annotations into it."),
      { modal: true },
      reload,
      keepMine,
    );
    if (choice === reload) {
      await panel.reloadFromDisk();
    } else if (choice === keepMine) {
      await panel.keepMine(payload);
    }
  } finally {
    panel.dismissAnnotationConflict();
  }
}

/** One editor's annotation prompts: conflicts, failures, exports, edits to the PDF's own. */
function attach(panel: PdfPanel): vscode.Disposable {
  let toldAboutPdfAnnotations = false;
  const subscriptions = [
    panel.onAnnotationConflict((payload) => {
      void resolveAnnotationConflict(panel, payload);
    }),
    panel.onAnnotationSaveFailed(async () => {
      const retry = t("Retry");
      const choice = await vscode.window.showErrorMessage(
        t("Could not save PDF annotations."),
        retry,
      );
      if (choice === retry) {
        panel.postAnnotationRetry();
      }
    }),
    panel.onAnnotationExport((data) => void exportCopy(panel.uri, data)),
    panel.onAnnotationEmbeddedEdit(async () => {
      if (toldAboutPdfAnnotations) {
        return;
      }
      toldAboutPdfAnnotations = true;
      const save = t("Save into This PDF");
      const choice = await vscode.window.showInformationMessage(
        t(
          "That annotation is part of the PDF file. VSCodian keeps changes to it only if you save them into the PDF.",
        ),
        save,
      );
      if (choice === save) {
        await saveIntoPdf(panel);
      }
    }),
  ];
  return vscode.Disposable.from(...subscriptions);
}

async function saveIntoPdf(panel: PdfPanel): Promise<void> {
  const relative = vscode.workspace.asRelativePath(panel.uri, false);
  if (isProtectedPdf(panel.uri)) {
    const exportCopy = t("Export Annotated Copy…");
    const choice = await vscode.window.showWarningMessage(
      t(
        "{0} is in a protected folder ({1}), so VSCodian does not write it. Its annotations stay in .vscodian/pdf-annotations.",
        relative,
        PROTECTED_FOLDERS,
      ),
      exportCopy,
    );
    if (choice === exportCopy) {
      panel.writeAnnotations("copy");
    }
    return;
  }
  const save = t("Save into PDF");
  const saveConfirmedLoad = panel.openSaveConfirmation();
  let confirmed = false;
  try {
    const choice = await vscode.window.showWarningMessage(
      t("Save the annotations into {0}?", relative),
      {
        modal: true,
        detail: t(
          "This rewrites the PDF file, so its SHA-256 changes. Annotations kept for the file as it is now stay kept for that version.",
        ),
      },
      save,
    );
    if (choice === save) {
      confirmed = true;
      saveConfirmedLoad();
    }
  } finally {
    // Confirmed saves keep the hold until the write or the conflict dialog settles.
    if (!confirmed) {
      panel.dismissAnnotationConflict();
    }
  }
}

async function exportCopy(
  source: vscode.Uri,
  data: ArrayBuffer,
): Promise<void> {
  const name = path.posix.basename(source.path).replace(/\.pdf$/iu, "");
  const folder = isProtectedPdf(source)
    ? (vscode.workspace.getWorkspaceFolder(source)?.uri ??
      vscode.Uri.joinPath(source, ".."))
    : vscode.Uri.joinPath(source, "..");
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(folder, `${name} (annotated).pdf`),
    filters: { PDF: ["pdf"] },
    saveLabel: t("Export"),
  });
  if (!target) {
    return;
  }
  const relative = vscode.workspace.asRelativePath(target, false);
  const refusal = copyRefusal(source, target, isProtectedPdf);
  if (refusal === "source") {
    void vscode.window.showErrorMessage(
      t(
        "Export Annotated Copy writes a new file; use Save Annotations into This PDF to change this one.",
      ),
    );
    return;
  }
  if (refusal === "protected") {
    void vscode.window.showErrorMessage(
      t(
        "{0} is in a protected folder ({1}), so VSCodian does not write it",
        relative,
        PROTECTED_FOLDERS,
      ),
    );
    return;
  }
  try {
    await writeNewCopy(target, new Uint8Array(data));
    void vscode.window.showInformationMessage(t("Exported {0}.", relative));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      void vscode.window.showErrorMessage(
        t(
          "{0} already exists, so VSCodian does not replace it. Choose another name.",
          relative,
        ),
      );
      return;
    }
    void vscode.window.showErrorMessage(
      t("Could not export the annotated copy: {0}", String(error)),
    );
  }
}
