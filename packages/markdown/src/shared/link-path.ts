/**
 * What a new Markdown link names and shows: the path in Obsidian's New link
 * format, and its text escaped. `@workshop/agents/link-destination` then
 * encodes the path.
 */
import {
  folderOf,
  nameOf,
  relativeLinkPath,
  relativeVaultPath,
} from "./vault-path";

/** Obsidian's **New link format** (`vscodian.markdown.links.newLinkFormat`). */
export type LinkFormat = "shortest" | "relative" | "absolute";

export interface LinkedFile {
  /** The vault paths of the file the link names and of the note it is in. */
  target: string;
  source: string;
  format: LinkFormat;
  /** Whether no other vault file has the target's name, case ignored. */
  isNameUnique: boolean;
  /** Whether the vault has a file at a path, case ignored. */
  hasFile(path: string): boolean;
}

/**
 * The path a new Markdown link writes, a note's `.md` included. `absolute`
 * starts with `/`, which VS Code's preview, GitHub and Obsidian read from the
 * vault root.
 */
export function markdownLinkPath(link: LinkedFile): string {
  const path = formattedPath(link);
  // A `:` reads as a URL scheme, and a leading space is trimmed away.
  return /:|^\s/u.test(path)
    ? explicitRelativePath(link.source, link.target)
    : path;
}

function formattedPath(link: LinkedFile): string {
  const { target, source, format } = link;
  if (format === "relative") {
    return relativeLinkPath(folderOf(source), target, link.hasFile);
  }
  if (format === "absolute") {
    return `/${target}`;
  }
  if (!link.isNameUnique && target.includes("/")) {
    return target;
  }
  // A bare name is looked for beside the note before anywhere else.
  const name = nameOf(target);
  const folder = folderOf(source);
  const beside = folder ? `${folder}/${name}` : name;
  return beside !== target && link.hasFile(beside) ? `/${target}` : name;
}

/**
 * A path the writer typed, or one of a missing note, kept as it is: `./` only
 * where its `:` would read as a URL scheme. A typed address (`https://…`)
 * stays one.
 */
export function linkPathAsTyped(path: string): string {
  const isKept = /^\.{0,2}\/|:\/\//u.test(path);
  return path.includes(":") && !isKept ? `./${path}` : path;
}

/** `target` from the note's folder, starting `./` or `../`. */
export function explicitRelativePath(source: string, target: string): string {
  const path = relativeVaultPath(folderOf(source), target);
  return path.startsWith("../") ? path : `./${path}`;
}

/**
 * In a line of Markdown: what reads the same inside a link's text (code, math,
 * an escape, an address in `<…>`), or else one character that would not. That
 * is a bracket, a table's `|`, a last `\\`, or the `:`, `.` or `@` that makes
 * a bare address a link of its own.
 */
const LINE_PART =
  /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|\$(?!\s)(?:\\.|[^$\\])+(?<!\s)\$(?!\d)|\\[\s\S]|<[a-z][^\s<>]*>|[[\]|\\]|(?<=\bhttps?):(?=\/\/)|(?<=\bwww)\.|(?<=[\w.+-])@(?=[\w-]+\.)/giu;

/** `[[…`, `[text](…` or `[text][…`: a link, which a link's text cannot hold. */
const HELD_LINK = /\[\[|\]\(|\]\[/u;

/**
 * The text of a link to a heading: its line as written, so its marks show,
 * with a backslash only where the link would break without one (brackets of
 * any kind: the index reads even a balanced pair as a link). A line that holds
 * a link of its own gives way to `plain`, the heading without its marks.
 */
export function headingLinkText(written: string, plain: string): string {
  const unquoted = written.replace(LINE_PART, (part) =>
    part.length > 1 ? "" : part,
  );
  const line = HELD_LINK.test(unquoted) ? plain : written;
  return line.replace(LINE_PART, (part) =>
    part.length > 1 ? part : `\\${part}`,
  );
}

/** Plain text as a link's: it must not end the link, or split a table row. */
export function escapeLabel(text: string): string {
  return text.replace(/[\\[\]|]/gu, "\\$&");
}
