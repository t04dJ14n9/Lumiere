import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
import { contributionId } from "../../shared/setting-schema";
import { viewTitleWhen } from "../../shared/view-context";

const VIEW_ID = contributionId("outgoingLinks");
const EXTRA_CONTEXT_CONTEXT = `${VIEW_ID}.extraContext`;
const SORT_DOCUMENT_CONTEXT = `${VIEW_ID}.sortByDocument`;
const SORT_ALPHABETICAL_CONTEXT = `${VIEW_ID}.sortAlphabetical`;
const SORT_ALPHABETICAL_REVERSE_CONTEXT = `${VIEW_ID}.sortAlphabeticalReverse`;
const SORT_MODIFIED_CONTEXT = `${VIEW_ID}.sortByModifiedTime`;
const SORT_MODIFIED_REVERSE_CONTEXT = `${VIEW_ID}.sortByModifiedTimeReverse`;

export const config = Schema.object({
  sortOrder: Schema.union([
    "document",
    "alphabetical",
    "alphabeticalReverse",
    "byModifiedTime",
    "byModifiedTimeReverse",
  ])
    .default("document")
    .description(
      "Order of Links and Unlinked mentions in the Forward links view. `document` is the order in the note, as in Obsidian, with links in properties first. The others sort by file name or modified time.",
    ),
  extraContext: Schema.boolean()
    .default(false)
    .description(
      "Show the lines above and below each Unlinked mention match (Obsidian “Show more context”). Off by default.",
    ),
});

export default defineManifest({
  id: "outgoingLinks",
  title: "Forward links",
  description:
    "Forward links view: what the active note links to, notes not created yet among them, and unlinked mentions.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host"],
  capabilities: ["vaultIndex", "views", "navigation", "commands"],
  config,
  contributes: {
    commands: [
      {
        id: "outgoingLinks.sortByDocument",
        title: "✓ Order in the note",
        palette: false,
      },
      {
        id: "outgoingLinks.sortByAlphabetical",
        title: "✓ File name (A to Z)",
        palette: false,
      },
      {
        id: "outgoingLinks.sortByAlphabeticalReverse",
        title: "✓ File name (Z to A)",
        palette: false,
      },
      {
        id: "outgoingLinks.sortByModifiedTime",
        title: "✓ Modified time (new to old)",
        palette: false,
      },
      {
        id: "outgoingLinks.sortByModifiedTimeReverse",
        title: "✓ Modified time (old to new)",
        palette: false,
      },
      {
        id: "outgoingLinks.enableExtraContext",
        title: "Show More Context",
        palette: false,
      },
      {
        id: "outgoingLinks.disableExtraContext",
        title: "✓ Show More Context",
        palette: false,
      },
    ],
    menus: [
      {
        command: "outgoingLinks.sortByDocument",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_DOCUMENT_CONTEXT),
        group: "outgoingSort@1",
      },
      {
        command: "outgoingLinks.sortByAlphabetical",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_ALPHABETICAL_CONTEXT),
        group: "outgoingSort@1",
      },
      {
        command: "outgoingLinks.sortByAlphabeticalReverse",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_ALPHABETICAL_REVERSE_CONTEXT),
        group: "outgoingSort@1",
      },
      {
        command: "outgoingLinks.sortByModifiedTime",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_MODIFIED_CONTEXT),
        group: "outgoingSort@1",
      },
      {
        command: "outgoingLinks.sortByModifiedTimeReverse",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_MODIFIED_REVERSE_CONTEXT),
        group: "outgoingSort@1",
      },
      {
        command: "outgoingLinks.enableExtraContext",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, `!${EXTRA_CONTEXT_CONTEXT}`),
        group: "outgoing@1",
      },
      {
        command: "outgoingLinks.disableExtraContext",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, EXTRA_CONTEXT_CONTEXT),
        group: "outgoing@1",
      },
    ],
    views: [
      {
        id: "outgoingLinks",
        name: "Forward Links",
        scope: "workbench",
        container: "vscodian",
        visibility: "visible",
        welcome: "Open a note in VSCodian to see its forward links.",
      },
    ],
  },
} as const);
