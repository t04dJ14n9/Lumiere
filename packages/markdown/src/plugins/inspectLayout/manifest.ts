import { defineManifest } from "../../shared/manifest";

export default defineManifest({
  id: "inspectLayout",
  title: "Inspect layout",
  description:
    "Closes VS Code's side bars and panel while a diagram, image or the vault graph is inspected, and opens them again.",
  kind: "core",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["layout"],
} as const);
