/**
 * What the card on a highlight shows for one link: the block of the note that
 * holds it (the property line, heading, paragraph, list item, table row,
 * quote or callout), with links to places VSCodian cannot open from the card
 * shown by their labels.
 *
 * The extension cuts a window of the note around the link (`note-window.ts`);
 * the viewer finds the block in it here.
 */
import { isNoteLink } from "./mark-note";
import type { NoteWindow } from "./note-window";
import type { TextFragmentQuery } from "./pdf-backlink-resolve";

const QUOTE = /^\s*>/u;
const HEADING = /^\s{0,3}#{1,6}\s/u;
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/u;
const FENCE = /^\s*(?:```|~~~)/u;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/u;

/**
 * The block around the window's link, as Markdown for the card; undefined
 * when all it says is the link, and the passage the link names.
 */
export function noteBlock(
  window: NoteWindow,
  passage?: TextFragmentQuery,
): string | undefined {
  const lines = window.text.split(/\r\n|\r|\n/u);
  const before = window.text.slice(0, window.offset);
  const at = before.split(/\r\n|\r|\n/u).length - 1;
  const property = window.atStart ? propertyLine(lines, at) : undefined;
  if (property !== undefined) {
    return shown(property);
  }
  const isQuote = QUOTE.test(lines[at]!);
  const block = isQuote
    ? quoteAround(lines, at, passage)
    : plainBlockAround(lines, at);
  return saysMore(block, passage) ? shown(block.join("\n")) : undefined;
}

/** A link in the front matter: its line, under its key when it is in a list. */
function propertyLine(
  lines: readonly string[],
  at: number,
): string | undefined {
  const end = lines.indexOf("---", 1);
  if (lines[0] !== "---" || at < 1 || end < at) {
    return undefined;
  }
  const line = lines[at]!.replace(/(:\s+|-\s+)(["'])(.*)\2\s*$/u, "$1$3");
  if (!ITEM.test(line)) {
    return line;
  }
  const key = lines
    .slice(1, at)
    .reverse()
    .find((above) => /^[^\s-]/u.test(above));
  return key ? `${key}\n${line}` : line;
}

function plainBlockAround(lines: readonly string[], at: number): string[] {
  if (HEADING.test(lines[at]!)) {
    return [lines[at]!];
  }
  return tableRow(lines, at) ?? listItem(lines, at) ?? paragraph(lines, at);
}

/** Whether a line starts something of its own, ending a paragraph. */
function startsBlock(line: string): boolean {
  return [QUOTE, HEADING, ITEM, FENCE].some((start) => start.test(line));
}

function isBlank(line: string | undefined): boolean {
  return line === undefined || line.trim() === "";
}

function paragraph(lines: readonly string[], at: number): string[] {
  const goesOn = (line: string | undefined) =>
    !isBlank(line) && !startsBlock(line!);
  let start = at;
  while (goesOn(lines[start - 1])) {
    start--;
  }
  let end = at + 1;
  while (goesOn(lines[end])) {
    end++;
  }
  return lines.slice(start, end);
}

/** The header of the table the link is in, its rule, and the link's row. */
function tableRow(lines: readonly string[], at: number): string[] | undefined {
  let start = at;
  while (!isBlank(lines[start - 1]) && lines[start - 1]!.includes("|")) {
    start--;
  }
  const rule = lines[start + 1];
  if (!lines[at]!.includes("|") || !rule || !TABLE_RULE.test(rule)) {
    return undefined;
  }
  const head = [lines[start]!, rule];
  return at > start + 1 ? [...head, lines[at]!] : head;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** The first line of the list item holding line `at`, if one does. */
function itemStart(lines: readonly string[], at: number): number | undefined {
  const indent = indentOf(lines[at]!);
  let afterBlank = false;
  for (let index = at; index >= 0; index--) {
    const line = lines[index]!;
    if (isBlank(line)) {
      // Only an indented line can belong to an item across a blank one.
      if (indent === 0) {
        return undefined;
      }
      afterBlank = true;
    } else if (ITEM.test(line)) {
      // Without a blank between, an unindented line still continues the item.
      if (index === at || indentOf(line) < indent || !afterBlank) {
        return index;
      }
    } else if (startsBlock(line) || (afterBlank && indentOf(line) === 0)) {
      return undefined;
    }
  }
  return undefined;
}

/** The list item with its continuation lines and children, dedented. */
function listItem(lines: readonly string[], at: number): string[] | undefined {
  const start = itemStart(lines, at);
  if (start === undefined) {
    return undefined;
  }
  const indent = indentOf(lines[start]!);
  let end = start + 1;
  for (let index = end; index < lines.length; index++) {
    const line = lines[index]!;
    if (isBlank(line)) {
      continue;
    }
    const isChild = indentOf(line) > indent;
    const isLazy = index === end && !startsBlock(line);
    if (!isChild && !isLazy) {
      break;
    }
    end = index + 1;
  }
  return lines.slice(start, end).map((line) => line.slice(indent));
}

/** The whole quote or callout, less its copy of the passage. */
function quoteAround(
  lines: readonly string[],
  at: number,
  passage: TextFragmentQuery | undefined,
): string[] {
  let start = at;
  while (QUOTE.test(lines[start - 1] ?? "")) {
    start--;
  }
  let end = at + 1;
  while (QUOTE.test(lines[end] ?? "")) {
    end++;
  }
  const inner = lines
    .slice(start, end)
    .map((line) => line.replace(/^\s*> ?/u, ""));
  const callout = /^\[!([^\]|]+)[^\]]*\][+-]?\s*/u.exec(inner[0]!);
  if (callout) {
    const title = inner[0]!.slice(callout[0].length);
    const isOnlyLinks = !said(title);
    inner[0] = isOnlyLinks ? "" : `**${title}**`;
  }
  const isPdfCallout = callout?.[1]!.toLowerCase() === "pdf";
  const kept = withoutQuotes(
    inner,
    (quoted) => isPdfCallout || isPassage(quoted, passage),
  );
  return trimmed(kept).map((line) => `> ${line}`.trimEnd());
}

/** `lines` without each nested quote that `drop` picks. */
function withoutQuotes(
  lines: readonly string[],
  drop: (quoted: string) => boolean,
): string[] {
  const kept: string[] = [];
  let quote: string[] = [];
  const close = () => {
    const text = quote.map((line) => line.replace(/^[\s>]+/u, "")).join(" ");
    if (quote.length && !drop(text)) {
      kept.push(...quote);
    }
    quote = [];
  };
  for (const line of lines) {
    if (QUOTE.test(line)) {
      quote.push(line);
    } else {
      close();
      kept.push(line);
    }
  }
  close();
  return kept;
}

function trimmed(lines: readonly string[]): string[] {
  const kept = [...lines];
  while (kept.length && isBlank(kept[0])) {
    kept.shift();
  }
  while (kept.length && isBlank(kept.at(-1))) {
    kept.pop();
  }
  return kept;
}

/** Letters and digits only, so line breaks, hyphens and marks do not matter. */
function fold(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function isPassage(
  text: string,
  passage: TextFragmentQuery | undefined,
): boolean {
  if (!passage) {
    return false;
  }
  const said = fold(text);
  const { textStart, textEnd } = passage;
  return textEnd === undefined
    ? said === fold(textStart)
    : said.startsWith(fold(textStart)) && said.endsWith(fold(textEnd));
}

const MARKDOWN_LINK =
  /(!?)\[((?:[^[\]]|\[[^[\]]*\])*)\]\(\s*(<[^<>]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"]*")?\s*\)/gu;
/** `\|` is how a table cell writes a wikilink's alias. */
const WIKILINK = /!?\[\[([^[\]|]*?)(?:\\?\|([^[\]]*))?\]\]/gu;
const PDF_PATH = /\.pdf(?:$|#)/iu;

/** What a line says besides links to PDFs, list and quote marks. */
function said(text: string): string {
  return fold(
    text
      .replace(MARKDOWN_LINK, (link, _bang, _label, target: string) =>
        PDF_PATH.test(target.replace(/[<>]/gu, "")) ? "" : link,
      )
      .replace(WIKILINK, (link, target: string) =>
        PDF_PATH.test(target) ? "" : link,
      )
      .replace(/^[\s>]*(?:\d+[.)]\s)?/gmu, ""),
  );
}

function saysMore(
  block: readonly string[],
  passage: TextFragmentQuery | undefined,
): boolean {
  const words = said(block.join("\n"));
  return words !== "" && !(passage && isPassage(words, passage));
}

/** As the card renders it: hidden parts gone, links by their labels. */
function shown(markdown: string): string {
  return markdown
    .replace(/%%[\s\S]*?%%/gu, "")
    .replace(/[ \t]+\^[\w-]+[ \t]*$/gmu, "")
    .replace(MARKDOWN_LINK, (link, bang: string, label: string, target) =>
      !bang && isNoteLink(target) ? link : label,
    )
    .replace(WIKILINK, (_link, target: string, alias?: string) =>
      // An embed's `|300` is its size, not its name.
      alias && !/^\d+(?:x\d+)?$/u.test(alias) ? alias : target,
    )
    .trimEnd();
}
