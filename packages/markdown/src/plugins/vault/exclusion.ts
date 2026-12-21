export interface ExclusionOptions {
  /**
   * VSCodian's own extension, for filters written in VS Code's settings: a
   * plain entry holding `*`, `?` or `{a,b}` is a glob over the vault path,
   * where `**` crosses folders. Off for filters read from `.obsidian`, where
   * those characters mean nothing, as in Obsidian.
   */
  globs?: boolean;
  /** Called with each `/…/` entry that is not a valid regular expression. */
  onInvalid?: (filter: string) => void;
}

/**
 * `vscodian.markdown.vault.excludedFiles`, Obsidian's **Excluded files**
 * (`userIgnoreFilters`), matched as Obsidian 1.15.1 does against a file's
 * vault path: each entry is trimmed and empty ones are ignored; `/…/` with
 * more than two characters is a regular expression (flag `i`, tested
 * anywhere in the path, so add `^` to anchor it); any other entry is a
 * case-insensitive raw prefix, with no folder boundary (`Daily` also matches
 * `Dailyish.md`). A regular expression that does not compile is skipped.
 */
export function exclusionMatcher(
  filters: readonly string[],
  options: ExclusionOptions = {},
): (path: string) => boolean {
  const tests: ((path: string) => boolean)[] = [];
  for (const filter of filters) {
    const test = filterTest(filter.trim(), options);
    if (test) {
      tests.push(test);
    }
  }
  return (path) => tests.some((matches) => matches(path));
}

function filterTest(
  filter: string,
  options: ExclusionOptions,
): ((path: string) => boolean) | undefined {
  if (filter.length === 0) {
    return undefined;
  }
  let pattern: RegExp;
  if (filter.length > 2 && filter.startsWith("/") && filter.endsWith("/")) {
    try {
      pattern = new RegExp(filter.slice(1, -1), "i");
    } catch {
      options.onInvalid?.(filter);
      return undefined;
    }
  } else if (options.globs && /[*?{]/.test(filter)) {
    pattern = globToRegExp(filter.replace(/^\/+/, ""));
  } else {
    pattern = new RegExp(`^${escapeRegExp(filter)}`, "i");
  }
  return (path) => pattern.test(path);
}

/** Obsidian's escape set for a plain entry, so every character stands for itself. */
function escapeRegExp(text: string): string {
  return text.replace(/[.?*+^$[\]\\(){}|-]/g, "\\$&");
}

/** Translate a glob into an anchored regular expression. */
export function globToRegExp(glob: string): RegExp {
  let source = "";
  let braces = 0;
  for (let at = 0; at < glob.length; at++) {
    const char = glob[at]!;
    if (char === "*" && glob[at + 1] === "*") {
      const slash = glob[at + 2] === "/";
      source += slash ? "(?:.*/)?" : ".*";
      at += slash ? 2 : 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else if (char === "{") {
      braces++;
      source += "(?:";
    } else if (char === "}" && braces > 0) {
      braces--;
      source += ")";
    } else if (char === "," && braces > 0) {
      source += "|";
    } else {
      source += char.replace(/[.+^$()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/** Folders the index never enters: hidden ones (`.git`, `.obsidian`, `.trash`) and `node_modules`. */
export function isIgnoredPath(path: string): boolean {
  return path
    .split("/")
    .some((segment) => segment.startsWith(".") || segment === "node_modules");
}
