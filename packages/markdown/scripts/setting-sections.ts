/**
 * The sections of VSCodian's settings, in the order Settings shows them and
 * each section's settings in theirs. Keys are relative to
 * `vscodian.markdown.`; `plugins.` stands for every setting under it.
 */
const SETTING_SECTIONS: readonly (readonly [string, readonly string[]])[] = [
  [
    "Editor",
    [
      "preset",
      "editor.defaultMode",
      "editor.readableLineLength",
      "editor.fontSize",
      "editor.lineHeight",
      "editor.strictLineBreaks",
      "editor.autosave",
      "editor.rightToLeft",
      "editor.dragScrollSpeed",
      "vim.caretStyle",
      "stickyScroll.maxLines",
      "editor.firstPaintSnapshot",
      "editor.reclaimTextEditor",
    ],
  ],
  [
    "Links and files",
    [
      "links.useWikilinks",
      "links.newLinkFormat",
      "linkUpdates.mode",
      "links.focusNewTab",
      "links.folderNote",
      "files.newNoteFolder",
      "files.newNoteTemplate",
      "files.attachmentFolder",
      "attachments.deleteUnlinkedAttachments",
      "templates.folder",
      "templates.dateFormat",
      "templates.timeFormat",
      "scratch.folder",
      "vault.excludedFiles",
      "vault.showUnsupportedFiles",
      "vault.rootMarkers",
      "obsidianCompat.configFolder",
    ],
  ],
  [
    "Properties",
    [
      "properties.display",
      "properties.listPreviewCount",
      "properties.dateFormat",
      "properties.firstDayOfWeek",
      "properties.use24HourTime",
    ],
  ],
  [
    "Lists and formatting",
    [
      "editor.useTabs",
      "editor.tabSize",
      "autoPair.brackets",
      "autoPair.markdown",
      "folding.heading",
      "folding.indent",
    ],
  ],
  [
    "Views and side bar",
    [
      "backlinks.sortOrder",
      "backlinks.extraContext",
      "outgoingLinks.sortOrder",
      "outgoingLinks.extraContext",
      "outline.followCursor",
      "outline.expandMode",
      "tags.viewSort",
      "tags.viewNested",
      "graph.defaultMode",
      "graph.localDepth",
      "graph.colorBy",
      "graph.maxNodes",
      "graph.maxEdges",
      "pagePreview.hoverWithoutModifier",
      "backlinks.onlyThisPage",
    ],
  ],
  ["Embeds, diagrams and math", ["diagrams.zoom", "math.macros", "marp.open"]],
  ["Git", ["gitGutter.compareTo", "gitDiffEditor.diffEditor"]],
  [
    "Agents",
    [
      "copyLinkForAgent.target",
      "editor.warmTextDocument",
      "editor.reclaimInPlaceTextEditor",
    ],
  ],
  ["Plugin switches", ["plugins.", "debug.logging"]],
];

type Schemas = Record<string, unknown>;

export interface SettingSection {
  readonly title: string;
  readonly order: number;
  readonly properties: Schemas;
}

/** The settings, by full id, sorted into their sections; each must be in one. */
export function settingSections(
  prefix: string,
  properties: Schemas,
): SettingSection[] {
  const unplaced = new Set(Object.keys(properties));
  const sections = SETTING_SECTIONS.map(([title, keys], index) => {
    const ids = keys.flatMap((key) =>
      key.endsWith(".")
        ? [...unplaced].filter((id) => id.startsWith(`${prefix}${key}`))
        : [`${prefix}${key}`].filter((id) => unplaced.has(id)),
    );
    for (const id of ids) {
      unplaced.delete(id);
    }
    return {
      title,
      order: index + 1,
      properties: Object.fromEntries(
        ids.map((id, order) => [
          id,
          { ...(properties[id] as object), order: order + 1 },
        ]),
      ),
    };
  });
  if (unplaced.size > 0) {
    throw new Error(
      `Settings in no section (add them to setting-sections.ts): ${[...unplaced].join(", ")}`,
    );
  }
  return sections;
}

/** Every setting of the sections, by id, in the order Settings shows them. */
export function sectionProperties(
  sections: readonly SettingSection[],
): Schemas {
  return Object.assign({}, ...sections.map((section) => section.properties));
}
