import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";

export const config = Schema.object({
  /** VSCodian PDF's palette, for `[!PDF|name]` callouts (pdf-colors.ts). */
  linkColors: Schema.unknown(),
}).default({});

export default defineManifest({
  id: "callouts",
  title: "Callouts",
  description: "Render callouts and remember their disclosure state per panel.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["syntax", "rendering", "commands"],
  config,
  nativeConfigKeys: { linkColors: "vscodian.pdf.linkColors" },
  contributes: {
    menus: [
      {
        command: "insertCallout",
        location: "webview/context",
        submenu: "insert",
        when: "webviewSection == 'markdownContent'",
        group: "insert@4",
      },
      // Obsidian's menu on a drawn callout: Edit, then Callout type, before
      // the items of a link in it (links puts its Copy between the two).
      ...(
        [
          ["editMenuCallout", 1],
          ["changeMenuCalloutType", 3],
        ] as const
      ).map(([command, order]) => ({
        command,
        location: "webview/context" as const,
        when: "webviewSection == 'markdownContent' && vscodian.markdown.onCallout",
        group: `0_callout@${order}`,
      })),
    ],
    commands: [
      {
        id: "insertCallout",
        title: "Insert Callout",
        shortTitle: "Callout",
        editorCommand: "editor:insert-callout",
      },
      // For the innermost callout at the caret.
      {
        id: "changeCalloutType",
        title: "Change Callout Type…",
        editorCommand: "editor:change-callout-type",
      },
      // The note menu's own: they act on the callout right-clicked.
      {
        id: "editMenuCallout",
        title: "Edit Callout",
        editorCommand: "editor:edit-menu-callout",
        palette: false,
      },
      {
        id: "changeMenuCalloutType",
        title: "Change Callout Type…",
        editorCommand: "editor:change-menu-callout-type",
        palette: false,
      },
    ],
  },
});
