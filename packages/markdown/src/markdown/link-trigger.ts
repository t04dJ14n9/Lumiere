import {
  encodeLinkFragment,
  encodeLinkPath,
} from "@workshop/agents/link-destination";
import { escapeLabel, linkPathAsTyped } from "../shared/link-path";
import { mediaKind } from "../shared/media-kinds";
import { decodeLinkPath, isExternalLink } from "../shared/vault-path";

/**
 * What the text typed after `[[`, or inside the parentheses of a Markdown
 * link (`[text](`), asks the suggestion list for: notes, a note's headings,
 * or its blocks. Pure, so the VSCodian editor (a CodeMirror line) and VS
 * Code's text editor (a line of the document) read a trigger the same way.
 */
export interface LinkTrigger {
  /** `display`: the text after `|`, for which `note`'s aliases are offered. */
  kind: "link" | "heading" | "block" | "display";
  query: string;
  /** The note a heading or block belongs to; empty for the note being edited. */
  note?: string;
  /** `^` typed without `#` (`[[Note^`): the link gets its `#`. */
  bare?: boolean;
  /** Where accepting starts replacing: an offset in the text before the caret. */
  from: number;
  closeLink: true;
  /**
   * The text is the destination of a Markdown link, so `)` finishes it, and
   * `query` and `note` are the typed text decoded (`%20` is a space). How the
   * path was begun says how it is completed: `root` after a leading `/` (the
   * vault's root), `relative` after `./` or `../`, else `format`, the New
   * link format.
   */
  destination?: "format" | "relative" | "root";
}

/** `before` is the text of the caret's line up to the caret. */
export function linkTrigger(before: string): LinkTrigger | undefined {
  return wikilinkTrigger(before) ?? destinationTrigger(before);
}

function wikilinkTrigger(before: string): LinkTrigger | undefined {
  const match = /\[\[([^\]\n[]*)$/.exec(before);
  if (!match) {
    return undefined;
  }
  const typed = match[1]!;
  const end = before.length;
  const bar = typed.indexOf("|");
  if (bar >= 0) {
    return displayTrigger(typed, bar, end);
  }
  const base = { from: end - typed.length, closeLink: true } as const;
  if (typed.startsWith("^^")) {
    return { ...base, kind: "block", query: typed.slice(2) };
  }
  const hash = typed.indexOf("#");
  const caret = typed.lastIndexOf("^");
  if (hash < 0 && caret >= 0) {
    // `[[Note^` lists the note's blocks too, as in Obsidian; the `#` comes
    // with the picked id.
    const query = typed.slice(caret + 1);
    return {
      ...base,
      kind: "block",
      query,
      note: typed.slice(0, caret),
      bare: true,
      from: end - query.length - 1,
    };
  }
  if (hash < 0) {
    return { ...base, kind: "link", query: typed };
  }
  const fragment = typed.slice(hash + 1);
  const block = fragment.startsWith("^");
  const query = block ? fragment.slice(1) : fragment;
  return {
    ...base,
    kind: block ? "block" : "heading",
    query,
    note: typed.slice(0, hash),
    from: end - query.length,
  };
}

/**
 * After `|` the note's aliases are offered; after an image's, its size is
 * typed, so nothing is. A table writes the `|` as `\|`.
 */
function displayTrigger(
  typed: string,
  bar: number,
  end: number,
): LinkTrigger | undefined {
  const note = typed.slice(0, bar).replace(/\\$/u, "").split("#")[0]!;
  if (mediaKind(note) === "image") {
    return undefined;
  }
  const query = typed.slice(bar + 1);
  return {
    kind: "display",
    query,
    note,
    from: end - query.length,
    closeLink: true,
  };
}

/**
 * The end of the link text and the destination typed so far: `](` and then
 * no space, parenthesis or `<` (an angle-bracketed destination may hold
 * spaces, which this does not follow). `![alt](` is the same, as `![[` is.
 */
const DESTINATION = /\]\(([^\s()<]*)$/;

function destinationTrigger(before: string): LinkTrigger | undefined {
  const match = DESTINATION.exec(before);
  if (!match) {
    return undefined;
  }
  const typed = match[1]!;
  const close = match.index;
  if (
    isExternalLink(typed) ||
    isEscaped(before, close) ||
    !hasLinkText(before, close)
  ) {
    return undefined;
  }
  const end = before.length;
  const base = {
    closeLink: true,
    destination: destinationStart(typed),
  } as const;
  const hash = typed.indexOf("#");
  if (hash < 0) {
    return {
      ...base,
      kind: "link",
      query: withoutDirectoryPrefix(decodeLinkPath(typed)),
      from: end - typed.length,
    };
  }
  const fragment = typed.slice(hash + 1);
  const block = fragment.startsWith("^");
  const query = block ? fragment.slice(1) : fragment;
  return {
    ...base,
    kind: block ? "block" : "heading",
    query: decodeLinkPath(query),
    note: decodeLinkPath(typed.slice(0, hash)),
    from: end - query.length,
  };
}

function destinationStart(typed: string): "format" | "relative" | "root" {
  if (typed.startsWith("/")) {
    return "root";
  }
  return /^\.\.?\//.test(typed) ? "relative" : "format";
}

/**
 * Whether the `]` at `close` ends a link's text: a `[` before it on the line
 * balances it. `[[Note]](` is a wikilink and a parenthesis, not a link.
 */
function hasLinkText(before: string, close: number): boolean {
  let depth = 1;
  for (let at = close - 1; at >= 0; at--) {
    if (isEscaped(before, at)) {
      continue;
    }
    if (before[at] === "]") {
      depth++;
    } else if (before[at] === "[" && --depth === 0) {
      return !(before[at + 1] === "[" && before[close - 1] === "]");
    }
  }
  return false;
}

function isEscaped(text: string, at: number): boolean {
  let slashes = 0;
  while (text[at - 1 - slashes] === "\\") {
    slashes++;
  }
  return slashes % 2 === 1;
}

/**
 * A path's own name, to match: where it starts (`/`, `./`, `../`) says where
 * to look for the note, not what it is called.
 */
function withoutDirectoryPrefix(path: string): string {
  const name = path.replace(/^(?:\.{1,2}\/|\/)+/, "");
  return name === "." || name === ".." ? "" : name;
}

/** What follows the caret inside a wikilink that `]]` already closes. */
export interface LinkRest {
  /** What is left of the old target, up to `|` or `]]`. */
  target: string;
  /** The alias with its `|` (`\|` in a table), or empty. */
  alias: string;
  /** The length of both and the `]]`. */
  length: number;
}

const LINK_REST = /^((?:(?!\\?\|)[^[\]])*)(\\?\|(?:(?!\[\[|\]\]).)*)?\]\]/u;

/** `after` is the text of the caret's line from the caret on. */
export function linkRest(after: string): LinkRest | undefined {
  const match = LINK_REST.exec(after);
  return match
    ? { target: match[1]!, alias: match[2] ?? "", length: match[0].length }
    : undefined;
}

/** The `[[…` around the caret, as the Markdown link that says the same. */
export interface TypedLink {
  /** Where the `[[` is in the text before the caret. */
  from: number;
  /** How much of the text after the caret the link takes: the rest and `]]`. */
  replaceAfter: number;
  insert: string;
  /** Where the caret goes in `insert`: after it, or inside empty brackets. */
  caret: number;
}

/** The `[[…` around the caret, split at its `|`. */
function typedWikilink(before: string, after: string) {
  const from = before.lastIndexOf("[[");
  const rest = linkRest(after);
  const typed = `${before.slice(from + 2)}${rest?.target ?? ""}${rest?.alias ?? ""}`;
  // A table row writes the `|` as `\|`.
  const bar = /\\?\|/u.exec(typed);
  return {
    from,
    replaceAfter: rest?.length ?? 0,
    target: bar ? typed.slice(0, bar.index) : typed,
    words: bar ? typed.slice(bar.index + bar[0].length) : "",
  };
}

/** What a typed link shows and names besides what was typed. */
export interface TypedLinkChoice {
  /** A picked alias: the text, and its note's destination, already encoded. */
  alias?: { text: string; destination: string } | undefined;
  /** Without a `|words`, the last heading named is the text. */
  namesHeading?: boolean | undefined;
}

/**
 * What Obsidian writes for the text typed after `[[` with Use Wikilinks off
 * (Shift+Enter, or Enter with no match): `[words](the%20path)`, the path as
 * typed and `words` what follows `|`.
 */
export function typedMarkdownLink(
  before: string,
  after: string,
  { alias, namesHeading }: TypedLinkChoice = {},
): TypedLink {
  const typed = typedWikilink(before, after);
  const [path = "", ...names] = typed.target.split("#");
  const heading = namesHeading ? names.at(-1) : undefined;
  const words = alias?.text ?? (typed.words || (heading ?? ""));
  // `[[#Goals|` is of the note itself, whose heading needs no path.
  const isFragmentOnly = path === "" && names.length > 0;
  const picked = isFragmentOnly ? undefined : alias?.destination;
  const insert = `[${escapeLabel(words)}](${[
    picked ?? encodeLinkPath(linkPathAsTyped(path)),
    ...names.map((name) => encodeLinkFragment(name)),
  ].join("#")})`;
  return {
    from: typed.from,
    replaceAfter: typed.replaceAfter,
    insert,
    caret: words ? insert.length : 1,
  };
}
