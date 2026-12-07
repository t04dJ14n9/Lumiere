import { defineManifest } from "../../shared/manifest";

export default defineManifest({
  id: "footnotesView",
  title: "Footnotes view",
  description:
    "The Footnotes view: the active note's footnotes in number order, each opening where it is defined. Footnotes render whether it is on or off.",
  kind: "feature",
  // Obsidian's Footnotes view core plugin is off until turned on.
  defaultEnabled: false,
  surfaces: ["host"],
  capabilities: ["vaultIndex", "views", "navigation", "commands"],
  contributes: {
    commands: [
      {
        id: "footnotesView.show",
        title: "Show Footnotes",
        palette: true,
        scope: "workbench",
      },
    ],
    views: [
      {
        id: "footnotesView",
        name: "Footnotes",
        scope: "workbench",
        container: "lumiere",
        visibility: "collapsed",
        welcome: "Open a note to see its footnotes.",
      },
    ],
  },
} as const);
