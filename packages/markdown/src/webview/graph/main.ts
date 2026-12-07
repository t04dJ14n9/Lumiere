import "../l10n-init";
import type { VsCodeApi } from "./page";
import { startPanelGraph } from "./panel";
import "./graph.css";

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const app = document.getElementById("app");
if (!app) {
  throw new Error("Vault graph container is missing");
}
startPanelGraph(app, vscode);
