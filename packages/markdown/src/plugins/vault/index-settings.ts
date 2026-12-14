import type { VaultSettings } from "./api";
import { exclusionMatcher } from "./exclusion";

/** The settings that shape the index, comparable as one string. */
export function indexSettingsKey(settings: VaultSettings): string {
  const { folderNote, linkFormat, excludedFiles, excludedFilesAllowGlobs } =
    settings;
  return JSON.stringify([
    folderNote,
    linkFormat,
    excludedFiles,
    excludedFilesAllowGlobs,
  ]);
}

/** Compile once per settings change so a malformed filter is not logged per file. */
export function indexExclusions(
  settings: VaultSettings,
  report?: (message: string, error: unknown) => void,
): (path: string) => boolean {
  return exclusionMatcher(settings.excludedFiles, {
    globs: settings.excludedFilesAllowGlobs,
    onInvalid: (filter) =>
      report?.("Ignored an invalid Excluded files pattern", filter),
  });
}
