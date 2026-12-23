import type { PluginDeclaration } from "../../src/plugins/plugin-graph";
import { commandsWebview } from "../../src/plugins/commands/webview";
import { dialectWebview } from "../../src/plugins/dialect/webview";
import { documentWebview } from "../../src/plugins/document/webview";
import { editorWebview } from "../../src/plugins/editor/webview";
import { inspectLayoutWebview } from "../../src/plugins/inspectLayout/webview";
import { livePreviewWebview } from "../../src/plugins/livePreview/webview";
import { markersWebview } from "../../src/plugins/markers/webview";
import { renderWebview } from "../../src/plugins/render/webview";
import { resourcesWebview } from "../../src/plugins/resources/webview";
import { WEBVIEW_LOADERS } from "../../src/webview/features";

/** The core halves bootstrap.ts starts, and every half the loaders fetch. */
export async function webviewPlugins(): Promise<PluginDeclaration[]> {
  const core = [
    documentWebview,
    editorWebview,
    dialectWebview,
    commandsWebview,
    livePreviewWebview,
    renderWebview,
    resourcesWebview,
    markersWebview,
    inspectLayoutWebview,
  ];
  const features = await Promise.all(
    Object.values(WEBVIEW_LOADERS).map((load) => load()),
  );
  return [...core, ...features] as PluginDeclaration[];
}
