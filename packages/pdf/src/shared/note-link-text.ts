/**
 * The text that Copy Link for Notes copies, and Add Quote to Note inserts,
 * in one of three formats (`vscodian.pdf.noteLinkFormat`). `quote` is the
 * selection quoted with `> `, a blank line, then a Markdown link to each
 * selected page:
 *
 *     > Scaled dot-product attention
 *
 *     [p. 3](/papers/attention.pdf#page=3&selection=4,0,5,20&%3A~%3Atext=Scaled%20dot%2Dproduct%20attention)
 *
 * `callout` is PDF++'s "Quote in callout", which ends on an empty line of the
 * callout, where a comment is typed; `link` is the links alone. The viewer
 * composes it, for it has the page's text and numbers (`webview/note-text.ts`).
 *
 * The path is the PDF's path in its workspace folder behind a leading `/`,
 * which VSCodian's Markdown resolves from the vault root. Several pages are
 * several links on the one line (`[p. 4](…), [p. 5](…)`). Each link names its
 * page's place in every way the viewer could tell (`formatNoteDestination`):
 * Obsidian's `selection` numbers, and the passage (`note-link-passage.ts`);
 * a page with neither is the page alone. With regions on, a dragged region is
 * PDF++'s cropped embed, `![p. 3](…&rect=…)`.
 */
import { blockquote } from "@workshop/agents/handoff";
import {
  boundingRect,
  toViewRect,
  type PageRect,
  type ViewRect,
} from "./geometry";
import type { PdfSource } from "./agent-text";
import { UNSPACED } from "./page-text-fold";
import type { NoteLinkFormat } from "./note-link-format";
import {
  MAX_TEXT_LENGTH,
  namesPassages,
  selectedPages,
  type PagePassage,
  type PdfSelection,
} from "./selection";
import { formatNoteDestination } from "./text-fragment";
import type { PdfLocation, PdfPlace } from "./pdf-location";

export type { NoteLinkFormat };

/** A page's `selection=` numbers (`webview/text-items.ts`). */
export interface PageNumbers {
  page: number;
  selection: NonNullable<PdfPlace["selection"]>;
}

export interface NoteLinkOptions {
  format?: NoteLinkFormat;
  color?: string | undefined;
  regionsEnabled?: boolean;
  /** A region's box in the PDF's own coordinates (`pdfRect`). */
  rect?: PdfPlace["rect"];
  passages?: readonly PagePassage[];
  numbers?: readonly PageNumbers[];
}

/** A wrapped line's ends, joined as one sentence. */
const BREAK = "[ \\t]*\\n[ \\t]*";
const SOFT_HYPHEN = new RegExp(`[\\u00ad\\ufffe\\u0002]${BREAK}`, "gu");
/** A word cut in two: a hyphen at a line's end before a lower-case letter. */
const CUT_WORD = new RegExp(`(\\p{L})-${BREAK}(?=\\p{Ll})`, "gu");
/** A hyphen that belongs to its word ("self-Attention", "3-4"): no space after. */
const COMPOUND = new RegExp(`([\\p{L}\\p{N}]-)${BREAK}`, "gu");
/** Chinese and Japanese are written without spaces between lines. */
const UNSPACED_BREAK = new RegExp(
  `(?<=[${UNSPACED}])${BREAK}(?=[${UNSPACED}])`,
  "gu",
);

/** Text as the page wraps it, as a note holds it: one line a paragraph. */
export function joinLines(text: string): string {
  return text
    .replace(/\r\n?/gu, "\n")
    .split(/\n\s*\n/u)
    .map((paragraph) =>
      paragraph
        .trim()
        .replace(SOFT_HYPHEN, "")
        .replace(CUT_WORD, "$1")
        .replace(COMPOUND, "$1")
        .replace(UNSPACED_BREAK, "")
        .replace(/\s+/gu, " "),
    )
    .filter(Boolean)
    .join("\n\n");
}

/** A box of page space (from the crop box's top left, y down) as PDF++ writes `rect=`. */
export function pdfRect(
  crop: { left: number; top: number },
  [x1, y1, x2, y2]: PageRect,
): NonNullable<PdfPlace["rect"]> {
  return [
    Math.round(crop.left + x1),
    Math.round(crop.top - y2),
    Math.round(crop.left + x2),
    Math.round(crop.top - y1),
  ];
}

/**
 * `color=` is read back decoded, so a palette name with a character a
 * Markdown destination takes as syntax is written encoded.
 */
function linkColorName(color: string): string {
  return color.replace(
    /[%()<>|\\[\]]/gu,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** `[p. 4](/papers/attention.pdf#page=4)`: a page a selection or the reading page is on. */
function pageLink(source: PdfSource, location: PdfLocation): string {
  const color = location.color && linkColorName(location.color);
  const destination = formatNoteDestination(`/${source.path}`, {
    ...location,
    ...(color ? { color } : {}),
  });
  return `[p. ${location.page}](${destination})`;
}

/** Copy Link for Notes with nothing selected: the reading page's link. */
export function pageLinkText(source: PdfSource, page: number): string {
  return `${pageLink(source, { page })}\n`;
}

/**
 * `source.path` is relative to the PDF's workspace folder, with no leading
 * `/`; the caller has already refused a PDF outside every folder, which no
 * note could open.
 */
export function noteLinkText(
  selection: PdfSelection,
  source: PdfSource,
  options: NoteLinkOptions = {},
): string {
  const { format = "quote", color, rect, regionsEnabled } = options;
  if (regionsEnabled && !namesPassages(selection) && rect) {
    const { page } = selectedPages(selection)[0]!;
    return `!${pageLink(source, { page, rect, ...(color ? { color } : {}) })}\n`;
  }
  const links = selectedPages(selection)
    .map(({ page, rects }) =>
      pageLink(source, {
        page,
        ...placeOf(page, selection, options),
        ...(color ? { color } : {}),
        // A passage or numbers say where better than the box around it.
        ...boxOf(page, rects, options),
      }),
    )
    .join(", ");
  const selected = selection.text ?? "";
  // Longer than a report may be: the links alone, not a message refused.
  const quote = selected.length > MAX_TEXT_LENGTH ? "" : joinLines(selected);
  if (!quote || format === "link") {
    return `${links}\n`;
  }
  if (format === "callout") {
    const header = `> [!PDF|${(color ?? "").replace(/[\]|\n]/gu, "")}] ${links}`;
    return `${header}\n${blockquote(blockquote(quote))}\n> \n> `;
  }
  return `${blockquote(quote)}\n\n${links}\n`;
}

function placeOf(
  page: number,
  selection: PdfSelection,
  { passages, numbers }: NoteLinkOptions,
): Pick<PdfPlace, "selection" | "textFragment"> {
  if (!namesPassages(selection)) {
    return {};
  }
  const named = passages?.find((candidate) => candidate.page === page);
  const counted = numbers?.find((candidate) => candidate.page === page);
  return {
    ...(counted ? { selection: counted.selection } : {}),
    ...(named ? { textFragment: named.fragment } : {}),
  };
}

function boxOf(
  page: number,
  rects: PageRect[],
  options: NoteLinkOptions,
): { viewRect?: ViewRect } {
  const isPlaced =
    options.passages?.some((candidate) => candidate.page === page) ||
    options.numbers?.some((candidate) => candidate.page === page);
  return options.regionsEnabled && !options.rect && !isPlaced
    ? { viewRect: toViewRect(boundingRect(rects)) }
    : {};
}
