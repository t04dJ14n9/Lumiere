import {
  encodeLinkFragment,
  encodeLinkPath,
} from "@workshop/agents/link-destination";
import { headingSubpath } from "../../markdown/heading-subpath";
import {
  escapeLabel,
  explicitRelativePath,
  headingLinkText,
  linkPathAsTyped,
} from "../../shared/link-path";
import { mediaKind } from "../../shared/media-kinds";
import { isMarkdownPath } from "../../shared/vault-path";
import type { VaultFile, VaultIndex } from "../vault/api";
import type { Candidate, Value } from "./candidates";
import type { Query, Suggestion } from "./protocol";
import { t } from "@workshop/l10n";
export function materialize(options: {
  vault: VaultIndex;
  source: string;
  entry: Candidate;
  /** The note the list's `#` or `^` follows, as typed; none for `[[^^`. */
  note?: string;
  /** `^` was typed without `#`: the link's `#` comes with the id. */
  bare?: boolean;
  useWikilinks: boolean;
  /** Typed inside `[text](`: only the destination, or the fragment, is inserted. */
  destination?: Query["destination"];
}): Suggestion {
  const { vault, source, entry, note, useWikilinks, destination } = options;
  const base = {
    label: entry.label,
    detail: entry.detail,
    ...blockIdOf(entry, source),
  };
  if (destination) {
    const insert = destinationText(vault, entry, { source, destination });
    return { ...base, insert };
  }
  if (!useWikilinks) {
    const draft = draftText(vault, source, entry.value);
    return {
      ...base,
      insert: markdownLink(vault, entry, { source, note }),
      replaceLink: true,
      ...(draft !== undefined && { draft }),
    };
  }
  const globalBlock = note === undefined;
  const text = wikiText(vault, source, entry.value, globalBlock);
  const bare = options.bare && entry.value.kind === "block" && !globalBlock;
  return { ...base, insert: bare ? `#^${text}` : text };
}

/**
 * What a `[[` list with no match offers, as Obsidian does: a row that takes
 * what was typed and finishes the link, so Enter does not break the line
 * inside it.
 */
export function noMatch(options: {
  vault: VaultIndex;
  source: string;
  request: Query;
  useWikilinks: boolean;
}): Suggestion[] {
  const { kind, query, note, destination } = options.request;
  // A display text is always kept, so Enter finishes the link even when empty.
  const isEmpty = !(query || note) && kind !== "display";
  if (destination || kind === "tag" || isEmpty) {
    return [];
  }
  const row = {
    label: t("No match found"),
    detail: "",
    insert: "",
    keepTyped: true,
  };
  if (options.useWikilinks || !becomesMarkdown(options)) {
    return [row];
  }
  // A missing heading of this note is linked under its name.
  const namesHeading = kind === "heading" && note === "";
  return [{ ...row, markdown: true, ...(namesHeading && { namesHeading }) }];
}

/**
 * With Use Wikilinks off, whether Enter with no match writes the typed text as
 * a Markdown link. As in Obsidian, only a heading that another existing note
 * does not have stays as typed.
 */
function becomesMarkdown({
  vault,
  source,
  request,
}: {
  vault: VaultIndex;
  source: string;
  request: Query;
}): boolean {
  const { kind, note, bare } = request;
  if (kind === "link" || kind === "display") {
    return true;
  }
  // Without a note named there is only `[[#` to convert: not `[[^^` or `[[^`.
  if (!note) {
    return note === "" && !bare;
  }
  // A block typed with its `#`; `[[Note^` has none to write.
  if (kind === "block" && !bare) {
    return true;
  }
  const target = vault.resolveLink(note, source);
  return !target || !isMarkdownPath(target.path);
}

/** The id a picked block without one gets, as Obsidian adds it. */
function blockIdOf(entry: Candidate, source: string) {
  const value = entry.value;
  if (value.kind !== "block" || !value.newId) {
    return {};
  }
  return {
    blockId: {
      uri: value.target.uri,
      ...value.newId,
      here: value.target.path === source,
    },
  };
}
function wikiText(
  vault: VaultIndex,
  source: string,
  value: Value,
  globalBlock: boolean,
): string {
  if (value.kind === "literal") {
    return value.text;
  }
  if (value.kind === "heading") {
    return headingPath(value).join("#");
  }
  if (value.kind === "pdfSection") {
    // The alias cannot hold brackets: `]]` would end the link early.
    return `page=${value.page}|${value.title.replace(/[[\]]/gu, "")}`;
  }
  if (value.kind === "block") {
    return globalBlock
      ? `${vault.linkText(value.target, source)}#^${value.id}`
      : value.id;
  }
  const path = vault.linkText(value.target, source);
  const extension = value.target.extension;
  const written =
    extension.toLowerCase() === "markdown" ? `${path}.${extension}` : path;
  return written + displayPart(value, path);
}
/** `|` and the display text a wikilink to a file gets, if it gets one. */
function displayPart(
  value: Extract<Value, { kind: "file" }>,
  path: string,
): string {
  const text = value.alias ?? nameForPath(value.target, path);
  return text ? `|${text}` : "";
}
/**
 * With Use Wikilinks off, what `#` and `^` write for a row before they go on,
 * as in Obsidian: a wikilink-shaped draft the list can narrow, which becomes
 * the Markdown link once a heading or block is picked. None for a path a
 * wikilink cannot hold.
 */
function draftText(
  vault: VaultIndex,
  source: string,
  value: Value,
): string | undefined {
  if (value.kind === "heading") {
    return headingPath(value).join("#");
  }
  if (value.kind !== "file" && value.kind !== "literal") {
    return undefined;
  }
  const path =
    value.kind === "file"
      ? vault.markdownPath(value.target, source)
      : value.text;
  if (/[[\]#^|]/u.test(path)) {
    return undefined;
  }
  return value.kind === "file" ? path + displayPart(value, path) : path;
}
/**
 * The display text Obsidian adds to a link that needs folders: the file's
 * name, so the path does not show. An image's `|` would be its size.
 */
function nameForPath(file: VaultFile, path: string): string | undefined {
  const hasFolder = path.replace(/^\.?\//u, "").includes("/");
  return hasFolder && mediaKind(file.path) !== "image"
    ? file.basename
    : undefined;
}
function markdownLink(
  vault: VaultIndex,
  entry: Candidate,
  where: { source: string; note: string | undefined },
): string {
  const path = linkedPath(vault, entry.value, where);
  const fragment = fragmentOf(entry.value);
  const label = linkText(entry);
  return `[${label}](${path}${fragment === undefined ? "" : `#${fragment}`})`;
}

/**
 * The text Obsidian gives a Markdown link: an alias or the file's name, a
 * heading as its line has it, and nothing for a block, to be typed.
 */
function linkText({ label, value }: Candidate): string {
  if (value.kind === "heading") {
    return headingLinkText(value.written ?? value.text, value.text);
  }
  if (value.kind === "file") {
    return escapeLabel(value.alias ?? value.target.basename);
  }
  return value.kind === "block" ? "" : escapeLabel(label);
}

/** The encoded path of the Markdown link that replaces a `[[…`. */
function linkedPath(
  vault: VaultIndex,
  value: Value,
  { source, note }: { source: string; note: string | undefined },
): string {
  // A name that only links to a missing note has is kept as written there.
  if (value.kind === "literal") {
    return encodeLinkPath(linkPathAsTyped(value.text));
  }
  if (value.kind === "file") {
    return encodeLinkPath(vault.markdownPath(value.target, source));
  }
  const isOwn = value.target.path === source;
  // A heading or block of the note itself is only its `#` part.
  if (note === "" || (note === undefined && isOwn)) {
    return "";
  }
  return pathAfterTyping(vault, value.target, { note, source });
}

/**
 * The encoded path of a Markdown link to `target` when `note` was typed
 * before its `#` or `|`: that path, with `.md` added, as Obsidian keeps it,
 * unless a Markdown link would open another file by it. Then, or with nothing
 * typed, the path is in the New link format.
 */
function pathAfterTyping(
  vault: VaultIndex,
  target: VaultFile,
  { note, source }: { note: string | undefined; source: string },
): string {
  if (note) {
    const isShort = isMarkdownPath(target.path) && !isMarkdownPath(note);
    const typed = linkPathAsTyped(
      isShort ? `${note}.${target.extension}` : note,
    );
    const opened = vault.resolveLink(typed, source, "markdown");
    if (opened?.path === target.path) {
      return encodeLinkPath(typed);
    }
  }
  return encodeLinkPath(vault.markdownPath(target, source));
}

/**
 * What a link needs inside its parentheses when its text is written already:
 * a note's or file's path, or, once `#` is typed (and `^` for a block), the
 * heading, block id or PDF page.
 */
function destinationText(
  vault: VaultIndex,
  entry: Candidate,
  where: { source: string; destination: NonNullable<Query["destination"]> },
): string {
  const value = entry.value;
  if (value.kind === "block") {
    return encodeLinkFragment(value.id);
  }
  return (
    fragmentOf(value) ?? encodeLinkPath(destinationPath(vault, value, where))
  );
}

/** A path completed the way it was begun: `/`, `./` or neither. */
function destinationPath(
  vault: VaultIndex,
  value: Value,
  {
    source,
    destination,
  }: { source: string; destination: NonNullable<Query["destination"]> },
): string {
  if (value.kind === "literal") {
    const rooted = `/${value.text}`;
    return destination === "root" ? rooted : linkPathAsTyped(value.text);
  }
  if (destination === "root") {
    return `/${value.target.path}`;
  }
  return destination === "relative"
    ? explicitRelativePath(source, value.target.path)
    : vault.markdownPath(value.target, source);
}
/** The encoded text after `#` for a heading, block or PDF page; none for a note. */
function fragmentOf(value: Value): string | undefined {
  if (value.kind === "heading") {
    return headingPath(value)
      .map((name) => encodeLinkFragment(name))
      .join("#");
  }
  if (value.kind === "pdfSection") {
    return `page=${value.page}`;
  }
  return value.kind === "block"
    ? `^${encodeLinkFragment(value.id)}`
    : undefined;
}
/**
 * A heading as written after `#`, below any parents typed before it. As in
 * Obsidian it is made from the heading's line, marks included, which is what
 * Obsidian matches a link against.
 */
function headingPath(value: Extract<Value, { kind: "heading" }>): string[] {
  return [
    ...(value.parents ?? []),
    writtenHeading(value.written ?? value.text),
  ];
}
/** A heading of only such characters has no written form but its own. */
function writtenHeading(text: string): string {
  return headingSubpath(text) || text;
}
