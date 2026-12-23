import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";
export const config = Schema.object({
  heading: Schema.boolean()
    .default(true)
    .description("Let a heading fold its section, from the heading line."),
  indent: Schema.boolean()
    .default(true)
    .description(
      "Fold other blocks, such as list items, by their indentation where no heading section applies.",
    ),
});
export default defineManifest({
  id: "folding",
  title: "Folding",
  description:
    "Fold headings and indented blocks from the gutter or with commands, to hide what you are not working on.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["editorChrome", "commands"],
  config,
  contributes: {
    commands: [
      { id: "foldAll", title: "Fold All", editorCommand: "editor:fold-all" },
      {
        id: "unfoldAll",
        title: "Unfold All",
        editorCommand: "editor:unfold-all",
      },
      {
        id: "toggleFold",
        title: "Toggle Fold",
        editorCommand: "editor:toggle-fold",
      },
      { id: "foldMore", title: "Fold More", editorCommand: "editor:fold-more" },
      { id: "foldLess", title: "Fold Less", editorCommand: "editor:fold-less" },
    ],
  },
} as const);
