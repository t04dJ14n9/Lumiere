import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";
export const config = Schema.object({});
export default defineManifest({
  id: "indentGuides",
  title: "Indentation guides",
  description:
    "Draw vertical guide lines that show how deeply lists and indented lines are nested.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["editorChrome"],
  config,
} as const);
