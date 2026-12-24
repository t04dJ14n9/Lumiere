/**
 * Vault paths are POSIX-style, relative to the vault root, with no leading
 * slash: `folder/Note.md`. These helpers are pure so that the host, the
 * indexing worker and tests share one definition.
 */

/** Whether a stored link was written as Markdown or as a wikilink. */
export type LinkSyntax = "markdown" | "wikilink";

/** A link target split into its path and its `#heading` or `#^block` part. */
export interface Linkpath {
  path: string;
  subpath: string;
}

export function splitLinktext(linktext: string): Linkpath {
  const hash = linktext.indexOf("#");
  if (hash < 0) {
    return { path: linktext.trim(), subpath: "" };
  }
  return {
    path: linktext.slice(0, hash).trim(),
    subpath: linktext.slice(hash),
  };
}

/** `a/b/Note.md` → `a/b`; a file at the root has the folder `""`. */
export function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** `a/b/Note.md` → `Note.md`. */
export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** `Note.md` → `md`; `Note` → `""`. A leading dot does not start an extension. */
export function extensionOf(path: string): string {
  const name = nameOf(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : "";
}

/** `a/Note.md` → `Note`. */
export function stemOf(path: string): string {
  const name = nameOf(path);
  const extension = extensionOf(name);
  return extension ? name.slice(0, -extension.length - 1) : name;
}

export function isMarkdownPath(path: string): boolean {
  return /^(?:md|markdown)$/i.test(extensionOf(path));
}

/**
 * The key Obsidian's `uniqueFileLookup` uses: the lower-case basename for
 * notes (`Note.md` and the link `note` both give `note`), the lower-case file
 * name for anything else (`image.png`).
 */
export function lookupKey(path: string): string {
  const key = isMarkdownPath(path) ? stemOf(path) : nameOf(path);
  return key.toLowerCase();
}

/** The key of a link path, which may omit the `.md` extension. */
export function linkLookupKey(linkpath: string): string {
  const name = nameOf(linkpath);
  return lookupKey(extensionOf(name) ? name : `${name}.md`);
}

/**
 * Join and normalize segments, resolving `.` and `..`. Returns `undefined`
 * when the result would leave the vault root.
 */
export function joinVaultPath(...parts: string[]): string | undefined {
  const segments: string[] = [];
  for (const segment of parts.join("/").split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment !== "..") {
      segments.push(segment);
      continue;
    }
    if (segments.length === 0) {
      return undefined;
    }
    segments.pop();
  }
  return segments.join("/");
}

/**
 * `relative`, a `./` or `../` link path, joined onto `folder` as Obsidian
 * reads it: a `..` above the vault root is dropped instead of leaving the
 * vault, so the result is always a vault path.
 */
export function joinClamped(folder: string, relative: string): string {
  const segments: string[] = [];
  for (const segment of `${folder}/${relative}`.split("/")) {
    if (segment === "..") {
      segments.pop();
    } else if (segment && segment !== ".") {
      segments.push(segment);
    }
  }
  return segments.join("/");
}

/** The path of `target` relative to `folder`, using `../` where needed. */
export function relativeVaultPath(folder: string, target: string): string {
  const from = folder ? folder.split("/") : [];
  const to = target.split("/");
  let common = 0;
  while (
    common < from.length &&
    common < to.length - 1 &&
    from[common] === to[common]
  ) {
    common++;
  }
  const up = from.slice(common).map(() => "..");
  return [...up, ...to.slice(common)].join("/");
}

/**
 * The relative path a new link from a note in `folder` writes for `target`,
 * so that it reads back to `target`. A path without `./` or `../` is first
 * looked up from the vault root, so `X` written in `notes/` would open a
 * root `X.md`; when another file sits at the path the text would name,
 * `./` is put in front (`./X`), which is always joined to the note's folder.
 * `hasFile` answers for any vault path, ignoring case.
 */
export function relativeLinkPath(
  folder: string,
  target: string,
  hasFile: (path: string) => boolean,
): string {
  const path = relativeVaultPath(folder, target);
  if (!folder || path.startsWith("../")) {
    return path;
  }
  const written = withoutNoteExtension(path);
  const isShadowed = [written, `${written}.md`, `${written}.markdown`].some(
    (candidate) =>
      candidate.toLowerCase() !== target.toLowerCase() && hasFile(candidate),
  );
  return isShadowed ? `./${path}` : path;
}

/** `https:`, `mailto:`, `obsidian:` and similar links never name vault files. */
export function isExternalLink(link: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(link);
}

/** Markdown link destinations are percent-encoded; wikilinks are not. */
export function decodeLinkPath(link: string): string {
  try {
    return decodeURIComponent(link);
  } catch {
    return link;
  }
}

/**
 * The path a link's text names. A Markdown link's path arrives split from
 * its `#subpath` and decoded, so a `#` in it is part of a file name; a
 * wikilink's text still holds its subpath.
 */
export function linkpathOfText(linktext: string, syntax: LinkSyntax): string {
  return syntax === "markdown" ? linktext.trim() : splitLinktext(linktext).path;
}

/**
 * A Markdown link destination split at its first literal `#`, then decoded
 * part by part: an encoded `%23` stays in the path as the `#` of a file
 * name, and only a literal `#` starts the subpath.
 */
export function splitMarkdownDestination(destination: string): Linkpath {
  const { path, subpath } = splitLinktext(destination);
  return {
    path: decodeLinkPath(path).trim(),
    subpath: decodeLinkPath(subpath),
  };
}

/**
 * A link path without a note's `.md`, as Obsidian names an unresolved link:
 * `[[Note.md]]` and `[[Note]]` are the same missing note.
 */
export function withoutNoteExtension(path: string): string {
  return path.replace(/\.(?:md|markdown)$/iu, "");
}

/** What a link shows without a display of its own: `Alien > Ch 1`. */
export function linkLabel(target: string): string {
  const { path, subpath } = splitLinktext(target);
  return [path, ...subpath.split("#")].filter(Boolean).join(" > ");
}
