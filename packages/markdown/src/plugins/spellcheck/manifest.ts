import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";
export const config = Schema.object({});
export default defineManifest({
  id: "spellcheck",
  title: "Spellcheck",
  description:
    "Underline misspelled words as you type, with the dictionaries of your system.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["editorChrome"],
  config,
} as const);
