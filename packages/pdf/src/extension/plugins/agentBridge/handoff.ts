import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import {
  agentText,
  copiedAgentText,
  pageReferenceText,
} from "../../../shared/agent-text";
import type { PdfSelection } from "../../../shared/selection";
import type { PdfPanel } from "../pdf/panel";
import { displayPath } from "../../workspace-files";
import type { RegionSnapshots } from "../pdfRegions/region-snapshots";
import { isRegionsEnabled } from "../../regions-enabled";

/** A PDF selection for an agent: see `AgentHandoff.snapshot`. */
export interface AgentSnapshot {
  file: string;
  uri: string;
  sha256: string;
  selection: PdfSelection;
  agentText: string;
  regionImage?: string;
}

/**
 * The `handoff` service: turns an editor's selection into the text an agent
 * receives (see `shared/agent-text.ts` and packages/agents/docs/agent-handoff-format.md), and
 * hands it over. Copy link writes the locator and a short quote to the clipboard only;
 * the MCP bridge uses `snapshot`, which quotes the whole selection.
 *
 * Invariant: everything `snapshot` returns comes from one selection
 * snapshot, taken once; a reload cannot pair a selection with another
 * file's hash (see PdfSelectionState).
 */
export class AgentHandoff {
  constructor(private readonly regions: () => RegionSnapshots | undefined) {}

  /**
   * Copy link to this: clipboard only. With a selection, copies its locator
   * and quote, or a long one's locator alone (`copiedAgentText`); otherwise
   * the reading page's locator.
   * Does not open agent chat. Returns whether something was copied.
   */
  async copyLinkForAgent(panel: PdfPanel): Promise<boolean> {
    const regionsEnabled = isRegionsEnabled();
    const selected = panel.selectionSnapshot();
    let text: string | undefined;
    if (selected) {
      text = copiedAgentText(
        selected.selection,
        { path: displayPath(panel.uri) },
        {
          regionsEnabled,
          ...(selected.passages ? { passages: selected.passages } : {}),
        },
      );
    } else {
      const page = panel.view?.readingPage ?? panel.view?.page;
      if (page) {
        text = pageReferenceText({ path: displayPath(panel.uri) }, page);
      }
    }
    if (!text) {
      void vscode.window.showWarningMessage(
        t("Open a PDF page to copy a link."),
      );
      return false;
    }
    await vscode.env.clipboard.writeText(text);
    return true;
  }

  /**
   * The selection as an agent that asks for it should see it, without
   * touching the clipboard: its locator and whole quote, plus its parts.
   * With `notify`, the user hears why a region has no image (too large for
   * the snapshot limit, or a failed save).
   */
  async snapshot(
    panel: PdfPanel,
    options: { notify?: boolean } = {},
  ): Promise<AgentSnapshot | undefined> {
    const selected = panel.selectionSnapshot();
    if (!selected) {
      return undefined;
    }
    const image = await this.regions()?.save(panel, selected, options);
    const path = displayPath(panel.uri);
    return {
      file: path,
      uri: panel.uri.toString(),
      sha256: selected.sha256,
      selection: selected.selection,
      agentText: agentText(
        selected.selection,
        { path },
        {
          regionsEnabled: isRegionsEnabled(),
        },
      ),
      ...(image ? { regionImage: image.fsPath } : {}),
    };
  }
}
