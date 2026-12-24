import * as vscode from "vscode";
import type { Context, Plugin } from "@workshop/core";
import { backlinkLookup, type BacklinkLookup } from "./lookup";
import type { PdfPanel } from "../pdf/panel";
import type { PdfPanels } from "../pdf/panels";
import type {} from "../services";
import manifest from "./manifest";
import { wireOpenBacklinkNote } from "./open-note";
import { wirePreviewNote } from "./preview-note";

/** Changes to notes that come together (a save, a checkout) make one push. */
const PUSH_DELAY_MS = 250;

/** Backlink overlays: the links to each open PDF, from the vault index. */
export const pdfBacklinksPlugin: Plugin = {
  name: manifest.id,
  inject: {
    required: ["pdfPanels", "pdfVaults"],
    optional: ["pdfNoteOpener"],
  },
  provides: ["pdfBacklinks"],
  apply(ctx) {
    const panels = ctx.pdfPanels;
    const backlinks = backlinkLookup(ctx.pdfVaults);
    ctx.provide("pdfBacklinks", backlinks);
    wireOpenBacklinkNote(ctx, panels);
    wirePreviewNote(ctx, panels);
    const pushAll = wirePanelPush(ctx, panels, backlinks);
    const pushSoon = debounced(ctx, pushAll, PUSH_DELAY_MS);
    ctx.effect(() =>
      ctx.pdfVaults.onChange(() => {
        if (panels.all.length) {
          pushSoon();
        }
      }),
    );
    // A folder added or removed can give a PDF another vault, or none.
    ctx.own(
      vscode.workspace.onDidChangeWorkspaceFolders(pushSoon),
      "workspace folders listener",
    );
  },
};

/** `run` after `delayMs` of quiet; never after the plugin stops. */
function debounced(ctx: Context, run: () => void, delayMs: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  ctx.own({ dispose: () => clearTimeout(timer) }, "push timer");
  return () => {
    clearTimeout(timer);
    timer = setTimeout(run, delayMs);
  };
}

/**
 * Send each viewer its backlinks from its first page on, and again on each
 * call of the returned function. Asking can start the vault's indexing, which
 * must not compete with the PDF's load.
 */
function wirePanelPush(
  ctx: Context,
  panels: PdfPanels,
  backlinks: BacklinkLookup,
): () => void {
  const shown = new WeakSet<PdfPanel>();
  // The answer can wait for the vault to be built. An older push must not
  // overwrite a newer one (a note saved meanwhile), nor post to a viewer that
  // has closed or after the plugin has stopped.
  const generations = new WeakMap<PdfPanel, number>();
  let stopped = false;
  ctx.own(
    {
      dispose: () => {
        stopped = true;
      },
    },
    "push lifetime",
  );
  const pushPanel = (panel: PdfPanel): void => {
    if (!shown.has(panel)) {
      return;
    }
    const generation = (generations.get(panel) ?? 0) + 1;
    generations.set(panel, generation);
    void backlinks
      .hitsFor(panel.uri)
      .then((hits) => {
        const isCurrent =
          generations.get(panel) === generation &&
          !stopped &&
          panels.all.includes(panel);
        if (isCurrent) {
          panel.backlinks.set(hits);
        }
      })
      .catch((error) => ctx.logger.warn("Could not load PDF backlinks", error));
  };
  const watch = (panel: PdfPanel): void => {
    afterFirstPage(ctx, panel, () => {
      shown.add(panel);
      pushPanel(panel);
    });
  };
  panels.all.forEach(watch);
  ctx.own(panels.onDidOpen(watch), "open listener");
  return () => {
    if (!stopped) {
      panels.all.forEach(pushPanel);
    }
  };
}

/** `run` once the viewer has reported the page it shows. */
function afterFirstPage(ctx: Context, panel: PdfPanel, run: () => void): void {
  if (panel.view) {
    run();
    return;
  }
  const waiting = vscode.Disposable.from(
    panel.onDidChange(() => {
      if (panel.view) {
        void release();
        run();
      }
    }),
    panel.webviewPanel.onDidDispose(() => void release()),
  );
  const release = ctx.acquire(`first page:${panel.viewId}`, waiting);
}
