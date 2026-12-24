import { encodeLinkPath } from "@workshop/agents/link-destination";
import {
  decodeTextFragment,
  formatLocationFragment,
  parseLocationFragment,
  splitFragmentDirective,
  type PdfLocation,
} from "./pdf-location";
import type { ViewRect } from "./geometry";
import type { TextFragmentQuery } from "./pdf-backlink-resolve";

/**
 * What a passage's text must not carry raw: `%` (the escape), `-`, `,` and
 * `&` (the directive's own markers: its parts are `prefix-`, `start`, `end`
 * and `-suffix` between commas, and a directive ends at `&`), `~` (so no text spells `:~:`, which starts a
 * directive), whitespace and control characters, and what a Markdown link
 * destination or VSCodian's link readers take as syntax: `#`, `(` `)`, `<` `>`,
 * `|` (cuts a link at its alias) and `\` (an escape). A backtick is kept out
 * too: in CommonMark a code span ends a link that holds one. Format
 * characters (a zero-width joiner, a bidi mark) are escaped so a link cannot
 * hide text. Everything else, Chinese and other non-ASCII text above all,
 * stays as written.
 */
const PASSAGE_UNSAFE = /[%\-,&#()<>|\\`~\s\p{Cc}\p{Cf}\p{Cs}]/gu;

function percentEncode(char: string): string {
  const code = char.codePointAt(0)!;
  if (code < 0x80) {
    return `%${code.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  try {
    return encodeURIComponent(char);
  } catch {
    // A lone surrogate has no UTF-8 form.
    return "%EF%BF%BD";
  }
}

/** One part of a passage: single spaces, and nothing a link reader would misread. */
function encodePassagePart(text: string): string {
  return collapseWhitespace(text).replace(PASSAGE_UNSAFE, percentEncode);
}

/**
 * The WICG text directive for a passage:
 * `:~:text=[prefix-,]start[,end][,-suffix]`. Only what must be is
 * percent-encoded (`PASSAGE_UNSAFE`), so a Chinese passage stays readable in
 * the note. A string is the whole passage.
 */
export function encodeTextFragment(query: TextFragmentQuery | string): string {
  const { textStart, textEnd, prefix, suffix } =
    typeof query === "string" ? { textStart: query } : query;
  const [before, start, end, after] = [prefix, textStart, textEnd, suffix].map(
    (part) => (part ? encodePassagePart(part) : ""),
  );
  const parts = [before && `${before}-`, start, end, after && `-${after}`];
  return `:~:text=${parts.filter(Boolean).join(",")}`;
}

/**
 * A selection that spans PDF lines holds line breaks, which would encode as
 * `%0A`. Readers refuse control characters in a link (native-links
 * `localFragment`), so a multi-line quote would never open.
 */
function collapseWhitespace(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * A Markdown link destination for `path` at a page: `path#page=N`, then
 * `:~:text=…` for a passage (the WICG form, the directive right after the
 * fragment it belongs to) or `&viewrect=…` for a box. `text` is the whole
 * passage, or a `TextFragmentQuery` that names its two ends.
 */
export function formatPdfDeepLink(
  path: string,
  opts: {
    page: number;
    text?: string | TextFragmentQuery;
    viewRect?: ViewRect;
  },
): string {
  const pdfPart = formatLocationFragment({
    page: opts.page,
    ...(opts.viewRect ? { viewRect: opts.viewRect } : {}),
  });
  const target = encodeLinkPath(path);
  const query =
    typeof opts.text === "string" ? { textStart: opts.text } : opts.text;
  if (!query || !collapseWhitespace(query.textStart)) {
    return `${target}#${pdfPart}`;
  }
  return `${target}#${pdfPart}${encodeTextFragment(query)}`;
}

export { decodeTextFragment };

/**
 * The destination of a link in a note, which VSCodian, Obsidian and its PDF++
 * plugin all open at the place and highlight:
 * `path#page=3&selection=4,0,5,20&color=red&%3A~%3Atext=…`. Obsidian and
 * PDF++ read the parameters, VSCodian the passage first; the passage's
 * colons are encoded for Obsidian (`splitFragmentDirective`).
 */
export function formatNoteDestination(
  path: string,
  { textFragment, ...location }: PdfLocation,
): string {
  const passage =
    textFragment && collapseWhitespace(textFragment.textStart)
      ? `&${encodeTextFragment(textFragment).replaceAll(":", "%3A")}`
      : "";
  return `${encodeLinkPath(path)}#${formatLocationFragment(location)}${passage}`;
}

/**
 * What a link's fragment names: `parseLocationFragment`, and the passage of
 * a link that names no page.
 */
export function parsePdfDeepLinkFragment(
  fragment: string,
): Partial<PdfLocation> {
  const { directive } = splitFragmentDirective(fragment);
  const textFragment = directive ? decodeTextFragment(directive) : undefined;
  return (
    parseLocationFragment(fragment) ?? (textFragment ? { textFragment } : {})
  );
}
