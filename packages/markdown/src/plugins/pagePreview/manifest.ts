import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";
export const config = Schema.object({
  hoverWithoutModifier: Schema.boolean()
    .default(false)
    .description(
      "Preview internal links on hover without holding Ctrl or Cmd.",
    ),
});
export default defineManifest({
  id: "pagePreview",
  title: "Page Preview",
  description: "Preview internal links with a modifier hover or a command.",
  kind: "feature",
  config,
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["rendering", "vaultIndex", "navigation", "commands"],
  contributes: {
    commands: [
      {
        id: "previewLink",
        title: "Preview Link at Caret",
        editorCommand: "page-preview:preview-link",
      },
    ],
  },
});
