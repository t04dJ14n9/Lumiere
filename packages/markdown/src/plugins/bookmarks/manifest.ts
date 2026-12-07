import { defineManifest } from "../../shared/manifest";

export default defineManifest({
  id: "bookmarks",
  title: "Bookmarks",
  description:
    "Bookmarks view: the vault's Obsidian bookmarks (its bookmarks.json), to open the notes, headings, blocks, folders and links saved there.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host"],
  capabilities: ["views", "navigation"],
  contributes: {
    views: [
      {
        id: "bookmarks",
        name: "Bookmarks",
        scope: "workbench",
        // The file is read through Obsidian Compatibility, which knows the
        // vault's config folder: without it there is nothing to show.
        when: "config.lumiere.markdown.plugins.obsidianCompat.enabled",
        container: "lumiere",
        // Collapsed until opened: a collapsed view reads nothing.
        visibility: "collapsed",
        welcome: "Open a note or a folder to see its vault's bookmarks.",
      },
    ],
  },
} as const);
