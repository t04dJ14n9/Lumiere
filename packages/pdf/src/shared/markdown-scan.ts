/**
 * Which Markdown files the backlink index scans: the notes of the vault.
 */

/** `.md` and `.markdown`: both are notes to the Markdown editor. */
export const MARKDOWN_GLOB = "**/*.{md,markdown}";

export function isMarkdownPath(path: string): boolean {
  return /\.(?:md|markdown)$/iu.test(path);
}

/** Folders that hold other people's Markdown, never the user's notes. */
const DEPENDENCY_FOLDERS = ["**/node_modules/**", "**/.git/**"];

/**
 * Whether the note at `path` (relative to its workspace folder, `/`
 * separated) is inside one of the dependency folders: the file-system
 * watcher reports those notes too, and the scan never reads them.
 */
export function inDependencyFolder(path: string): boolean {
  return path
    .split("/")
    .slice(0, -1)
    .some((folder) => folder === "node_modules" || folder === ".git");
}

/** The globs of a `files.exclude` value that hide what they match: see `scanExclude`. */
function hiddenGlobs(value: unknown): string[] {
  return typeof value === "object" && value !== null
    ? Object.entries(value)
        .filter(([, enabled]) => enabled === true)
        .map(([glob]) => glob)
    : [];
}

/**
 * The `exclude` for `findFiles` in one workspace folder. VS Code applies
 * `files.exclude` only when `exclude` is `undefined`; any pattern replaces
 * it. So the setting is read and joined with the dependency folders into the
 * one pattern `findFiles` takes, and what the user hid stays hidden.
 *
 * `value` is the setting as VS Code gives it: an object from glob to `true`
 * (hidden), `false` (shown) or `{ when }`. A `when` condition cannot be
 * written as a glob, so such an entry is left out, as is one switched off.
 */
export function scanExclude(value: unknown): string {
  return `{${[...DEPENDENCY_FOLDERS, ...hiddenGlobs(value)].join(",")}}`;
}

/**
 * Whether `files.exclude` (`value`, as for `scanExclude`) hides the note at
 * `path` (relative to its workspace folder, `/` separated), as `findFiles`
 * would leave it out: a glob that names a folder hides everything in it, so
 * each folder above the note is tried as well as the note.
 */
export function hiddenByExclude(path: string, value: unknown): boolean {
  const globs = hiddenGlobs(value).map(globPattern);
  if (globs.length === 0) {
    return false;
  }
  const names = path.split("/").filter((name) => name !== "");
  const prefixes = names.map((_, at) => names.slice(0, at + 1).join("/"));
  return globs.some((pattern) =>
    prefixes.some((prefix) => pattern.test(prefix)),
  );
}

/** A glob's parts: `**` and `*` and `?`, braces and their commas, a `[a-z]` class, anything else. */
const GLOB_PART = /\*\*\/|\*\*|\*|\?|\{|\}|,|\[!?[^\]]+\]|./gsu;
const GLOB_PARTS: Readonly<Record<string, string>> = {
  "**/": "(?:.*/)?",
  "**": ".*",
  "*": "[^/]*",
  "?": "[^/]",
};

/** Matches nothing: a glob this cannot read hides nothing, as it did not before. */
const NEVER = /(?!)/u;

/** A glob (VS Code's, as `files.exclude` writes it) as a regular expression over a whole relative path. */
function globPattern(glob: string): RegExp {
  let braces = 0;
  const source = glob.replace(GLOB_PART, (part) => {
    if (part === "{") {
      braces++;
      return "(?:";
    }
    if (part === "}" && braces > 0) {
      braces--;
      return ")";
    }
    if (part === "," && braces > 0) {
      return "|";
    }
    if (part.length > 2 && part.startsWith("[")) {
      return part.replace("[!", "[^");
    }
    return GLOB_PARTS[part] ?? part.replace(/[.+^$(){}|[\]\\]/gu, "\\$&");
  });
  try {
    return braces === 0 ? new RegExp(`^${source}$`, "u") : NEVER;
  } catch {
    return NEVER;
  }
}
