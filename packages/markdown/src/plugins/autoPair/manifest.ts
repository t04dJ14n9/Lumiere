import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";
export const config = Schema.object({
  brackets: Schema.boolean()
    .default(true)
    .description(
      "Close brackets and quotes as you type, and delete an empty pair with Backspace, as Obsidian's Auto pair brackets does.",
    ),
  markdown: Schema.boolean()
    .default(true)
    .description(
      "Pair Markdown syntax as you type, as Obsidian's Auto pair Markdown syntax does: =, ~, $ and % wrap a selection, and a third backtick at the start of a line closes a code fence.",
    ),
});
export default defineManifest({
  id: "autoPair",
  title: "Auto pair",
  description:
    "Close brackets, quotes and Markdown markers as you type, like Obsidian's Auto pair settings.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["editing"],
  config,
} as const);
