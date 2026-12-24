import type { ObsidianOverrides } from "./api";

export const OVERRIDE_KEYS = [
  "links.useWikilinks",
  "links.newLinkFormat",
  "files.attachmentFolder",
  "files.newNoteFolder",
  "files.newNoteTemplate",
  "vault.excludedFiles",
  "properties.display",
  "editor.defaultMode",
  "linkUpdates.mode",
  "editor.useTabs",
  "editor.strictLineBreaks",
  "editor.rightToLeft",
  "folding.heading",
  "folding.indent",
  "autoPair.brackets",
  "autoPair.markdown",
] as const;

/**
 * The phase-one policies, then the editor booleans whose Obsidian setting
 * the help documents as per-vault (`Settings.md`). Absent or invalid values
 * contribute nothing. Not mapped: `tabSize` (the help names no tab-width
 * setting), `spellcheck` and `showIndentGuide` (their VSCodian switches are
 * read from the raw configuration by `when` clauses, which overrides do not
 * reach), and the display keys the owner chose to leave out.
 */
export function mapAppSettings(value: unknown): ObsidianOverrides {
  if (!isRecord(value)) {
    throw new Error("Obsidian app.json must contain an object.");
  }
  const entries: [string, unknown][] = [
    ["links.useWikilinks", invertBoolean(value.useMarkdownLinks)],
    [
      "links.newLinkFormat",
      member(value.newLinkFormat, ["shortest", "relative", "absolute"]),
    ],
    ["files.attachmentFolder", attachmentFolder(value.attachmentFolderPath)],
    ["files.newNoteFolder", newNoteFolder(value)],
    ["files.newNoteTemplate", stringValue(value.newFileTemplate)],
    ["vault.excludedFiles", ignoreFilters(value.userIgnoreFilters)],
    [
      "properties.display",
      member(value.propertiesInDocument, ["visible", "hidden", "source"]),
    ],
    ["editor.defaultMode", editingMode(value.livePreview)],
    ["linkUpdates.mode", linkUpdateMode(value.alwaysUpdateLinks)],
    ["editor.useTabs", booleanValue(value.useTab)],
    ["editor.strictLineBreaks", booleanValue(value.strictLineBreaks)],
    ["editor.rightToLeft", booleanValue(value.rightToLeft)],
    ["folding.heading", booleanValue(value.foldHeading)],
    ["folding.indent", booleanValue(value.foldIndent)],
    ["autoPair.brackets", booleanValue(value.autoPairBrackets)],
    ["autoPair.markdown", booleanValue(value.autoPairMarkdown)],
  ];
  return Object.freeze(
    Object.fromEntries(entries.filter(([, item]) => item !== undefined)),
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function member(
  value: unknown,
  allowed: readonly string[],
): string | undefined {
  return typeof value === "string" && allowed.includes(value)
    ? value
    : undefined;
}
function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
function invertBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? !value : undefined;
}
function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
function attachmentFolder(value: unknown): string | undefined {
  if (value === "/") {
    return "";
  }
  return typeof value === "string" ? value : undefined;
}
function newNoteFolder(app: Record<string, unknown>): string | undefined {
  if (app.newFileLocation === "root") {
    return "";
  }
  if (app.newFileLocation === "current") {
    return ".";
  }
  return app.newFileLocation === "folder" &&
    typeof app.newFileFolderPath === "string"
    ? app.newFileFolderPath
    : undefined;
}
function editingMode(value: unknown): string | undefined {
  if (typeof value !== "boolean") {
    return undefined;
  }
  return value ? "livePreview" : "source";
}
/** Obsidian's false asks on each rename; true updates without asking. */
function linkUpdateMode(value: unknown): "always" | "prompt" | undefined {
  if (typeof value !== "boolean") {
    return undefined;
  }
  return value ? "always" : "prompt";
}
function ignoreFilters(value: unknown): readonly string[] | undefined {
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string")
  ) {
    return undefined;
  }
  return Object.freeze([...value]);
}
