/**
 * VSCodian — Obsidian-style Markdown Editor & PDF Reader. The composition root of the extension: one
 * plugin tree (see @workshop/core) for both products, its output channel,
 * and the services every plugin may inject from the root. Each product adds
 * its own plugins; deactivation stops them all, last started first.
 */
import * as vscode from "vscode";
import { configureL10n } from "@workshop/l10n";
import { createRoot, type RootContext } from "@workshop/core";
import {
  outputLogger,
  pluginRank,
  startMarkdown,
  type MarkdownWorkshopApi,
} from "@workshop/markdown/host";
import {
  createPdfOutlines,
  readPdfLinkFragment,
  startPdf,
} from "@workshop/pdf/host";
import { pdfNoteOpener } from "./pdf-note-opener";
import { pdfVaults } from "./pdf-vaults";
import { pdfReading } from "./pdf-reading";
import { markdownNoteSelections } from "./note-selections";
import { createNoteInserter } from "./note-inserter";
import { insertIntoVSCodian } from "./vscodian-insert";
import { createOutlineHub } from "./outline/native";
import { OUTPUT_CHANNEL_NAME } from "./output-channel";

let root: RootContext | undefined;

export async function activate(
  context: vscode.ExtensionContext,
): Promise<MarkdownWorkshopApi> {
  const started = performance.now();
  // VS Code's display language: its bundle for VSCodian's own text, shared
  // with every module and handed to each webview page.
  configureL10n(vscode.l10n.bundle, vscode.env.language);
  const channel = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME, {
    log: true,
  });
  context.subscriptions.push(channel);
  const debugLogging = () =>
    vscode.workspace
      .getConfiguration("vscodian.markdown")
      .get("debug.logging", false);
  root = createRoot({
    rank: pluginRank,
    logger: outputLogger(channel, debugLogging),
  });
  root.provide("extensionContext", context);
  root.provide("outputChannel", channel);
  // Provided before PDF starts, so its agent bridge does not restart when
  // VSCodian's API arrives.
  const markdown: { api?: MarkdownWorkshopApi } = {};
  root.provide(
    "noteSelections",
    markdownNoteSelections(() => markdown.api),
  );
  // Add Quote to Note remembers the note used last, from here on.
  const inserter = createNoteInserter(vscode, {
    api: () => markdown.api,
    insert: insertIntoVSCodian(root),
  });
  context.subscriptions.push(inserter.watch());
  root.provide("noteInserter", inserter);
  // VSCodian reads PDF bookmarks, for `[[paper.pdf#`, with the viewer's PDFium.
  // Provided before VSCodian starts, so its editor host does not restart when it
  // arrives.
  const outlines = createPdfOutlines(context, channel);
  context.subscriptions.push({ dispose: () => outlines.dispose() });
  root.provide("pdfOutlines", outlines);
  // How a note's views read a link to a PDF: with the viewer's own reader, so
  // they list the page and passage the viewer would open.
  root.provide("pdfLinkFragments", { read: readPdfLinkFragment });
  root.provide("pdfVaults", pdfVaults(root));
  root.provide("pdfNoteOpener", pdfNoteOpener(root));
  root.provide("pdfReading", pdfReading(root));
  // The one Outline view both products attach to. Created here, before
  // either product starts, so it exists whichever one opens first.
  const outlineHub = createOutlineHub();
  context.subscriptions.push({ dispose: () => outlineHub.dispose() });
  root.provide("outlineHub", outlineHub);
  startPdf(root);
  const api = await startMarkdown(root, context);
  markdown.api = api;
  context.subscriptions.push(...inserter.follow(api));
  await root.settled();
  channel.info(`Activated in ${Math.round(performance.now() - started)} ms`);
  return api;
}

/** VS Code awaits this (unlike subscriptions' disposal), so teardown completes. */
export async function deactivate(): Promise<void> {
  const stopping = root;
  root = undefined;
  await stopping?.dispose();
}
