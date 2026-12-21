import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
import { contributionId } from "../../shared/setting-schema";
import { viewTitleWhen } from "../../shared/view-context";

const VIEW_ID = contributionId("tags");
const SORT_FREQUENCY_CONTEXT = `${VIEW_ID}.sortFrequency`;
const SORT_FREQUENCY_REVERSE_CONTEXT = `${VIEW_ID}.sortFrequencyReverse`;
const SORT_NAME_CONTEXT = `${VIEW_ID}.sortName`;
const SORT_NAME_REVERSE_CONTEXT = `${VIEW_ID}.sortNameReverse`;
const NESTED_CONTEXT = `${VIEW_ID}.nested`;

export const config = Schema.object({
  viewSort: Schema.union([
    "frequency",
    "frequencyReverse",
    "name",
    "nameReverse",
  ])
    .default("frequency")
    .description(
      "Order of the Tags view: `frequency` (most used first, as in Obsidian), `frequencyReverse` (least used first), `name` (A to Z) or `nameReverse` (Z to A).",
    ),
  viewNested: Schema.boolean()
    .default(false)
    .description(
      "Show nested tags (`#a/b`) under their parent in the Tags view, rather than as a flat list.",
    ),
});

export default defineManifest({
  id: "tags",
  title: "Tags",
  description:
    "Render tags, find notes with matching hierarchical tags, and list the vault's tags in the Tags view.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["syntax", "rendering", "vaultIndex", "views", "commands"],
  config,
  contributes: {
    commands: [
      {
        id: "tags.find",
        title: "Find Tag…",
        icon: "$(search)",
        // The view half starts with the first VSCodian editor (bootstrap's
        // deferred window features), so the palette offers it only then.
        scope: "editor",
      },
      {
        id: "tags.sortByFrequency",
        title: "✓ Frequency (most used first)",
        palette: false,
      },
      {
        id: "tags.sortByFrequencyReverse",
        title: "✓ Frequency (least used first)",
        palette: false,
      },
      {
        id: "tags.sortByName",
        title: "✓ Name (A to Z)",
        palette: false,
      },
      {
        id: "tags.sortByNameReverse",
        title: "✓ Name (Z to A)",
        palette: false,
      },
      {
        id: "tags.enableNested",
        title: "Show Nested Tags",
        palette: false,
      },
      {
        id: "tags.disableNested",
        title: "✓ Show Nested Tags",
        palette: false,
      },
    ],
    menus: [
      {
        command: "tags.find",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID),
        group: "navigation@1",
      },
      {
        command: "tags.sortByFrequency",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_FREQUENCY_CONTEXT),
        group: "tagsSort@1",
      },
      {
        command: "tags.sortByFrequencyReverse",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_FREQUENCY_REVERSE_CONTEXT),
        group: "tagsSort@1",
      },
      {
        command: "tags.sortByName",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_NAME_CONTEXT),
        group: "tagsSort@1",
      },
      {
        command: "tags.sortByNameReverse",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_NAME_REVERSE_CONTEXT),
        group: "tagsSort@1",
      },
      {
        command: "tags.enableNested",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, `!${NESTED_CONTEXT}`),
        group: "tagsNest@1",
      },
      {
        command: "tags.disableNested",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, NESTED_CONTEXT),
        group: "tagsNest@1",
      },
    ],
    views: [
      {
        id: "tags",
        name: "Tags",
        scope: "workbench",
        container: "vscodian",
        visibility: "collapsed",
        welcome: "Open a note in VSCodian to see the tags in its vault.",
      },
    ],
  },
} as const);
