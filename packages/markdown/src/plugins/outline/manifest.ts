import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";
import { COMMANDS_CONTEXT, FOLLOW_CURSOR_CONTEXT, VIEW_ID } from "./commands";
import { OUTLINE_SIDE_CONTEXT } from "../../shared/outline-hub";

export const config = Schema.object({
  followCursor: Schema.boolean()
    .default(true)
    .description(
      "Select and reveal the current heading in the Outline as the cursor moves or the note scrolls, without taking focus.",
    ),
  expandMode: Schema.union(["accordion", "all"])
    .default("accordion")
    .description(
      "How the Outline expands a note's headings while Follow Cursor is on: accordion keeps only the active path open; all expands every parent (previous behavior).",
    ),
});

/**
 * The title actions of the one Outline view while a note is in front. They
 * wait for this plugin's commands (`COMMANDS_CONTEXT`), not for the view's
 * ready key, which the composition root publishes for the whole view.
 */
function noteTitleWhen(...clauses: string[]): string {
  return [
    `view == ${VIEW_ID}`,
    `${OUTLINE_SIDE_CONTEXT} == markdown`,
    COMMANDS_CONTEXT,
    ...clauses,
  ].join(" && ");
}

export default defineManifest({
  id: "outline",
  title: "Outline",
  description:
    "Markdown Outline with expansion actions and optional cursor following. Go to Heading (Ctrl+Shift+O) searches the active VSCodian note's headings.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["views", "navigation", "commands", "keybindings"],
  config,
  contributes: {
    commands: [
      {
        id: "outline.expandAll",
        title: "Expand All",
        icon: "$(expand-all)",
        palette: false,
      },
      {
        id: "outline.enableFollowCursor",
        title: "Follow Cursor",
        palette: false,
      },
      {
        id: "outline.disableFollowCursor",
        // Extension commands have no native checked-state contribution.
        // Paired titles keep the checkmark visible in both native and rendered menus.
        title: "✓ Follow Cursor",
        palette: false,
      },
      {
        id: "outline.toggle",
        title: "Toggle Outline",
        icon: "$(list-tree)",
        palette: true,
        scope: "workbench",
      },
      {
        id: "outline.goToHeading",
        title: "Go to Heading…",
        palette: true,
        key: "ctrl+shift+o",
        mac: "cmd+shift+o",
      },
    ],
    keybindings: [
      {
        id: "outline.toggle",
        key: "ctrl+alt+o",
        // Match VSCodian PDF: Control+Command+O on macOS.
        // Editor-scoped so the same keys do not steal VSCodian PDF's outline toggle.
        mac: "ctrl+cmd+o",
      },
    ],
    menus: [
      {
        command: "outline.expandAll",
        location: "view/title",
        when: noteTitleWhen(),
        group: "navigation@1",
      },
      {
        command: "outline.enableFollowCursor",
        location: "view/title",
        when: noteTitleWhen(`!${FOLLOW_CURSOR_CONTEXT}`),
        group: "outline@1",
      },
      {
        command: "outline.disableFollowCursor",
        location: "view/title",
        when: noteTitleWhen(FOLLOW_CURSOR_CONTEXT),
        group: "outline@1",
      },
    ],
    views: [
      {
        id: "outline",
        name: "Outline",
        scope: "workbench",
        container: "vscodian",
        visibility: "visible",
        alwaysShown: true,
        welcome: "Open a note or PDF in VSCodian to see its outline.",
      },
    ],
  },
} as const);
