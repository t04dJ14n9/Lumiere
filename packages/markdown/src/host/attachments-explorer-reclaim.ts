/**
 * Offer to add a media file opened over a note as an attachment, for Explorer
 * drops without Shift.
 *
 * Workbench disables pointer events on custom-editor webviews during Explorer
 * drags unless Shift is held, so the drop opens a pinned tab instead of
 * reaching the page. That open cannot be told apart from any other pinned
 * open in the note's group (`code image.png` in a terminal, Quick Open, a
 * double-click), so the tab stays open and the reader is asked; only
 * "Add to Note" closes it and inserts the embed. A file that VSCodian opened
 * itself, or that the note links already, is not asked about.
 */
import * as vscode from "vscode";
import type { Disposer } from "@workshop/core";
import { shouldReclaimExplorerOpen } from "../attachments";
import { MARKDOWN_EDITOR } from "../shared/editor-provider";
import type { ExplorerAttachmentReclaimHandlers } from "../shared/host";
import { ownOpens } from "./reclaim-opt-out";
import { t } from "@workshop/l10n";

/**
 * Watch tab opens and convert matching pinned media tabs into attachments on
 * the prior VSCodian note in that column.
 */
export function registerAttachmentsExplorerReclaim(
  handlers: ExplorerAttachmentReclaimHandlers,
): Disposer {
  /** viewColumn → VSCodian note URI last known active in that column. */
  const priorVSCodian = new Map<number, string>();
  /** Each note and file already asked about in this window. */
  const asked = new Set<string>();
  const syncPrior = () => {
    const groups = vscode.window?.tabGroups?.all;
    if (!groups) {
      return;
    }
    for (const group of groups) {
      const column = group.viewColumn;
      if (column === undefined) {
        continue;
      }
      const active = group.activeTab;
      if (active && isVSCodianTab(active)) {
        const uri = tabUri(active)?.toString();
        if (uri) {
          priorVSCodian.set(column, uri);
          continue;
        }
      }
      // Clear when another editor is active so a later media open is not
      // mistaken for a drop onto this note.
      priorVSCodian.delete(column);
    }
  };
  syncPrior();
  const sub = vscode.window.tabGroups.onDidChangeTabs((event) => {
    // Decide with the priors from before these opens, which have already
    // taken the active tab; the question does not hold up the next opens.
    for (const tab of event.opened) {
      const offer = reclaimOffer(tab, priorVSCodian);
      if (!offer) {
        continue;
      }
      const pair = JSON.stringify([offer.vscodianUri, `${offer.resource}`]);
      if (!asked.has(pair)) {
        asked.add(pair);
        void offerAttachment(handlers, tab, offer);
      }
    }
    syncPrior();
  });
  return () => sub.dispose();
}

interface ReclaimOffer {
  resource: vscode.Uri;
  column: number;
  vscodianUri: string;
}

function reclaimOffer(
  tab: vscode.Tab,
  priorVSCodian: ReadonlyMap<number, string>,
): ReclaimOffer | undefined {
  const resource = tabUri(tab);
  const column = tab.group.viewColumn;
  if (!resource || column === undefined) {
    return undefined;
  }
  const priorNote = priorVSCodian.get(column);
  const vscodianTab = tab.group.tabs.find(isVSCodianTab);
  const vscodianUri = vscodianTab ? tabUri(vscodianTab)?.toString() : undefined;
  if (
    !vscodianUri ||
    ownOpens.has(resource.toString()) ||
    !shouldReclaimExplorerOpen({
      openedPath: resource.fsPath || resource.path,
      isPreview: tab.isPreview,
      groupHadVSCodianNote: true,
      priorActiveWasVSCodian: priorNote === vscodianUri,
    })
  ) {
    return undefined;
  }
  return { resource, column, vscodianUri };
}

/** Ask, unless the note links the file; on "Add to Note", close the media tab and insert the embed. */
async function offerAttachment(
  handlers: ExplorerAttachmentReclaimHandlers,
  tab: vscode.Tab,
  offer: ReclaimOffer,
): Promise<void> {
  if (await handlers.isLinked(offer.vscodianUri, offer.resource.toString())) {
    return;
  }
  const add = t("Add to Note");
  const choice = await vscode.window.showInformationMessage(
    t(
      "Add {0} to {1} as an attachment?",
      baseName(offer.resource),
      baseName(vscode.Uri.parse(offer.vscodianUri)),
    ),
    add,
  );
  if (choice !== add) {
    return;
  }
  // Close the workbench's open-on-drop tab; the plugin reveals the note.
  try {
    await vscode.window.tabGroups.close(tab, true);
  } catch {
    // Tab may already be gone.
  }
  await handlers.reclaim({
    resourceUri: offer.resource.toString(),
    column: offer.column,
    vscodianUri: offer.vscodianUri,
  });
}

function baseName(uri: vscode.Uri): string {
  return uri.path.split("/").pop() || uri.path;
}

function isVSCodianTab(tab: vscode.Tab): boolean {
  const input = tab.input;
  return (
    typeof vscode.TabInputCustom === "function" &&
    input instanceof vscode.TabInputCustom &&
    input.viewType === MARKDOWN_EDITOR.viewType
  );
}

function tabUri(tab: vscode.Tab): vscode.Uri | undefined {
  const input = tab.input as { uri?: vscode.Uri } | undefined;
  return input?.uri;
}
