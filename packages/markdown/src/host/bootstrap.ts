import { nativeLinksHost } from "../plugins/links/native-host";
import { nativeSuggestHost } from "../plugins/suggest/native-host";
import { features, pluginRank, workbenchFeatures } from "../plugins/catalog";
import { hostFeatures } from "./features";
import { createRoot } from "@workshop/core";
import { providePluginStates } from "../shared/plugin-state";
import { provideHostServices } from "../shared/host";
import type { BaseContext, Plugin, RootContext } from "@workshop/core";
import type { HostServices } from "../shared/host";
import type { VaultSystem } from "../plugins/vault/api";
import {
  inlineTitleHost,
  codeBlocksHost,
  markersHost,
  inspectLayoutHost,
  agentBridgeHost,
  ideContextHost,
  cursorBridgeHost,
  documentHost,
  editorHost,
  dialectHost,
  commandsHost,
  livePreviewHost,
  vaultHost,
  vaultsHost,
  resourcesHost,
  backlinksHost,
  outgoingLinksHost,
  outlineHost,
  projectsHost,
  quickSwitcherHost,
  wordCountHost,
  linkUpdatesHost,
  bridgeHost,
  attachmentsHost,
  scratchHost,
  templatesHost,
  gitDiffEditorHost,
  marpHost,
  tagsViewHost,
  settingsHost,
  obsidianCompatHost,
  graphHost,
  diffResourcesHost,
  vimHost,
} from "../plugins/host";
import { workbenchFeatures as startWorkbenchFeatures } from "./workbench-features";
import type { CursorBridgeConfig } from "../plugins/cursorBridge/host";

/** What only some editors offer the plugins. */
export interface BootstrapOptions {
  /** Cursor's Chat and Edit hand-off; without it the bridge stays off. */
  readonly cursorBridge?: CursorBridgeConfig;
}

/**
 * Start VSCodian's plugins in `root` (the extension's plugin tree;
 * tests get a fresh one). Nothing here may import `vscode`: other editors
 * start the same plugins over their own host services.
 */
export async function bootstrap(
  host: HostServices,
  vaultSystem?: VaultSystem,
  root: RootContext = createRoot({ rank: pluginRank }),
  options: BootstrapOptions = {},
): Promise<RootContext> {
  provideHostServices(root, host);
  providePluginStates(root);
  if (vaultSystem) {
    root.provide("vaultSystem", vaultSystem);
  }
  root.plugin(documentHost);
  root.plugin(vaultsHost);
  root.plugin(diffResourcesHost);
  // The editor host injects these services. Publish them first: a service
  // arriving after it started would restart it, unregistering the editor
  // provider and closing any editor VS Code was already opening.
  await root.settled();
  root.plugin(editorHost, {
    features,
    configure(context, panel) {
      // Panel trees are isolated: hand them the host services explicitly.
      provideHostServices(context, host);
      context.on("links/open", (request) =>
        root.bail("links/open", { ...request, editorId: panel.id }),
      );
      // The change bar emits this in the panel; the diff editor listens on the window.
      context.on("git-diff:open-full", (request) =>
        root.emit("git-diff:open-full", request),
      );
      if (host.settings.forNote(panel.document).preset === "obsidian") {
        context.plugin(vaultHost, { documentUri: panel.document.uri });
        context.plugin(resourcesHost, { panel });
        hostFeatures(context, panel, host);
      }
    },
  });
  root.plugin(markersHost);
  root.plugin(inspectLayoutHost);
  root.plugin(codeBlocksHost);
  root.plugin(inlineTitleHost);
  root.plugin(agentBridgeHost);
  root.plugin(cursorBridgeHost, options.cursorBridge);
  root.plugin(dialectHost);
  root.plugin(commandsHost, { features });
  root.plugin(settingsHost);
  root.plugin(livePreviewHost);
  startWindowFeatures(root, host);
  await root.settled();
  return root;
}

// Explorer renames never activate the extension or open a panel. Keep
// linkUpdates, settings preparation and commands usable in a cold window.
// Features that need a panel can wait for editor/ready.
// Graph starts at once: the Local Graph pane can be restored expanded, or
// opened, with no VSCodian editor ever opening, and its start only registers
// (the pane builds when it is shown).
const DEFERRED_WINDOW_FEATURES = [
  "backlinks",
  "outgoingLinks",
  "outline",
  "quickSwitcher",
  "wordCount",
  "bridge",
  "ideContext",
  "attachments",
  "scratch",
  "templates",
  "gitDiffEditor",
  "marp",
  "tags",
];

/**
 * Deferred features that also start with a PDF in front, though no note is
 * open: Backlinks lists the notes that link to it.
 */
const PDF_WINDOW_FEATURES = ["backlinks"];

/** Window plugins, including the Tags view, which shares an editor-feature manifest. */
function startWindowFeatures(root: BaseContext, host: HostServices): void {
  const plugins = [
    nativeLinksHost,
    nativeSuggestHost,
    backlinksHost,
    outgoingLinksHost,
    outlineHost,
    projectsHost,
    quickSwitcherHost,
    wordCountHost,
    linkUpdatesHost,
    bridgeHost,
    ideContextHost,
    attachmentsHost,
    scratchHost,
    templatesHost,
    gitDiffEditorHost,
    marpHost,
    tagsViewHost,
    obsidianCompatHost,
    graphHost,
    vimHost,
  ];
  const manifests = [...workbenchFeatures, ...features];
  startWorkbenchFeatures(
    root,
    host.settings,
    plugins.map((plugin) => ({
      manifest: manifests.find((item) => item.id === plugin.name)!,
      plugin: plugin as Plugin,
    })),
    {
      defer: DEFERRED_WINDOW_FEATURES,
      startForPdf: { names: PDF_WINDOW_FEATURES, editor: host.activeEditor },
    },
  );
}
