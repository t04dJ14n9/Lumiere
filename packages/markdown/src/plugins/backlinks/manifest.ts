import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
import { contributionId } from "../../shared/setting-schema";
import { viewTitleWhen } from "../../shared/view-context";

const VIEW_ID = contributionId("backlinks");
const EXTRA_CONTEXT_CONTEXT = `${VIEW_ID}.extraContext`;
const ONLY_PAGE_CONTEXT = `${VIEW_ID}.onlyThisPage`;
const FOLLOWS_PDF = "activeCustomEditorId == vscodian.pdf.viewer";
const SORT_ALPHABETICAL_CONTEXT = `${VIEW_ID}.sortAlphabetical`;
const SORT_ALPHABETICAL_REVERSE_CONTEXT = `${VIEW_ID}.sortAlphabeticalReverse`;
const SORT_MODIFIED_CONTEXT = `${VIEW_ID}.sortByModifiedTime`;
const SORT_MODIFIED_REVERSE_CONTEXT = `${VIEW_ID}.sortByModifiedTimeReverse`;

export const config = Schema.object({
  sortOrder: Schema.union([
    "alphabetical",
    "alphabeticalReverse",
    "byModifiedTime",
    "byModifiedTimeReverse",
  ])
    .default("alphabetical")
    .description(
      "Order of Linked and Unlinked mentions in the Backlinks view (Obsidian sortOrder). Created-time sorts are not offered.",
    ),
  extraContext: Schema.boolean()
    .default(false)
    .description(
      "Show the lines above and below each backlink match (Obsidian “Show more context”). Off by default.",
    ),
  onlyThisPage: Schema.boolean()
    .default(false)
    .description(
      "List only the links to the PDF page you are reading. Off by default.",
    ),
});

export default defineManifest({
  id: "backlinks",
  title: "Backlinks",
  description:
    "Backlinks view and status bar count for the active note or PDF, with unlinked mentions for a note.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host"],
  capabilities: ["vaultIndex", "views", "statusBar", "navigation", "commands"],
  config,
  contributes: {
    commands: [
      {
        id: "backlinks.sortByAlphabetical",
        title: "✓ File name (A to Z)",
        palette: false,
      },
      {
        id: "backlinks.sortByAlphabeticalReverse",
        title: "✓ File name (Z to A)",
        palette: false,
      },
      {
        id: "backlinks.sortByModifiedTime",
        title: "✓ Modified time (new to old)",
        palette: false,
      },
      {
        id: "backlinks.sortByModifiedTimeReverse",
        title: "✓ Modified time (old to new)",
        palette: false,
      },
      {
        id: "backlinks.enableExtraContext",
        title: "Show More Context",
        palette: false,
      },
      {
        id: "backlinks.disableExtraContext",
        title: "✓ Show More Context",
        palette: false,
      },
      {
        id: "backlinks.enableOnlyThisPage",
        title: "Only This Page",
        palette: false,
      },
      {
        id: "backlinks.disableOnlyThisPage",
        title: "✓ Only This Page",
        palette: false,
      },
    ],
    menus: [
      {
        command: "backlinks.sortByAlphabetical",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_ALPHABETICAL_CONTEXT),
        group: "backlinksSort@1",
      },
      {
        command: "backlinks.sortByAlphabeticalReverse",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_ALPHABETICAL_REVERSE_CONTEXT),
        group: "backlinksSort@1",
      },
      {
        command: "backlinks.sortByModifiedTime",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_MODIFIED_CONTEXT),
        group: "backlinksSort@1",
      },
      {
        command: "backlinks.sortByModifiedTimeReverse",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, SORT_MODIFIED_REVERSE_CONTEXT),
        group: "backlinksSort@1",
      },
      {
        command: "backlinks.enableExtraContext",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, `!${EXTRA_CONTEXT_CONTEXT}`),
        group: "backlinks@1",
      },
      {
        command: "backlinks.disableExtraContext",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, EXTRA_CONTEXT_CONTEXT),
        group: "backlinks@1",
      },
      {
        command: "backlinks.enableOnlyThisPage",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, FOLLOWS_PDF, `!${ONLY_PAGE_CONTEXT}`),
        group: "backlinks@2",
      },
      {
        command: "backlinks.disableOnlyThisPage",
        location: "view/title",
        when: viewTitleWhen(VIEW_ID, FOLLOWS_PDF, ONLY_PAGE_CONTEXT),
        group: "backlinks@2",
      },
    ],
    views: [
      {
        id: "backlinks",
        name: "Backlinks",
        scope: "workbench",
        container: "vscodian",
        visibility: "visible",
        initialSize: 40,
        welcome: "Open a note in VSCodian or a PDF to see its backlinks.",
      },
    ],
  },
} as const);
