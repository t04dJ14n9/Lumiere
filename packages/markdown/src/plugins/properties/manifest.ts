import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
import { contributionId } from "../../shared/setting-schema";
import { viewTitleWhen } from "../../shared/view-context";

const VIEW_ID = contributionId("allProperties");
const SORT_TITLES = {
  sortByFrequency: ["sortFrequency", "✓ Frequency (most used first)"],
  sortByFrequencyReverse: [
    "sortFrequencyReverse",
    "✓ Frequency (least used first)",
  ],
  sortByName: ["sortName", "✓ Name (A to Z)"],
  sortByNameReverse: ["sortNameReverse", "✓ Name (Z to A)"],
} as const;
const SORT_COMMANDS = Object.entries(SORT_TITLES).map(
  ([command, [context, title]]) => ({
    command: `allProperties.${command}`,
    context: `${VIEW_ID}.${context}`,
    title,
  }),
);
export const config = Schema.object({
  display: Schema.union(["visible", "hidden", "source"]).default("visible"),
  listPreviewCount: Schema.number()
    .min(0)
    .max(50)
    .default(0)
    .description(
      "How many list items to show before a Showing N of M control. 0, the default, shows them all, as Obsidian does. Applies to tags, aliases, cssclasses, and other lists.",
    ),
  viewSort: Schema.union([
    "frequency",
    "frequencyReverse",
    "name",
    "nameReverse",
  ])
    .default("frequency")
    .description(
      "Order of the All Properties view: `frequency` (in the most notes first), `frequencyReverse` (in the fewest first), `name` (A to Z) or `nameReverse` (Z to A).",
    ),
});
export default defineManifest({
  id: "properties",
  title: "Properties",
  description: "Edit YAML properties as typed fields, lists and ordered rows.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: [
    "rendering",
    "editing",
    "commands",
    "views",
    "vaultIndex",
    "fileWrites",
  ],
  config,
  contributes: {
    menus: [
      { command: "addProperty", location: "editor/title", group: "navigation" },
      ...SORT_COMMANDS.map(({ command, context }) => ({
        command,
        location: "view/title" as const,
        when: viewTitleWhen(VIEW_ID, context),
        group: "propertiesSort@1",
      })),
      {
        command: "properties.renameInVault",
        location: "view/item/context",
        when: `view == ${VIEW_ID} && viewItem == ${contributionId("property")}`,
        group: "1_modification@1",
      },
    ],
    commands: [
      {
        id: "addProperty",
        title: "Add File Property",
        icon: "$(symbol-property)",
        editorCommand: "markdown:add-metadata-property",
        key: "ctrl+;",
        mac: "cmd+;",
      },
      {
        id: "addAlias",
        title: "Add Alias",
        editorCommand: "markdown:add-alias",
      },
      {
        id: "clearProperties",
        title: "Clear File Properties",
        editorCommand: "markdown:clear-metadata-properties",
      },
      {
        id: "toggleFoldProperties",
        title: "Toggle Fold Properties",
        editorCommand: "editor:toggle-fold-properties",
      },
      {
        id: "properties.showAll",
        title: "Show All Properties",
        scope: "workbench",
      },
      {
        id: "properties.listNotes",
        title: "Notes with Property",
        palette: false,
        scope: "workbench",
      },
      {
        id: "properties.renameInVault",
        title: "Rename Property…",
        palette: false,
        scope: "workbench",
      },
      ...SORT_COMMANDS.map(({ command, title }) => ({
        id: command,
        title,
        palette: false,
        scope: "workbench" as const,
      })),
      {
        id: "properties.showFile",
        title: "Show File Properties",
        scope: "workbench",
      },
    ],
    views: [
      {
        id: "allProperties",
        name: "All Properties",
        scope: "workbench",
        container: "lumiere",
        visibility: "collapsed",
        welcome: "Open a note in Lumiere to see the properties in its vault.",
      },
      {
        id: "fileProperties",
        name: "File Properties",
        type: "webview",
        scope: "workbench",
        container: "lumiere",
        visibility: "collapsed",
      },
    ],
  },
});
