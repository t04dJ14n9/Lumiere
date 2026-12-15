/**
 * What the reader has selected in a PDF, as the viewer reports it to the
 * extension. The webview is untrusted, so the extension accepts a selection
 * only through `parseSelection`.
 */
import { isPageRect, type PageRect } from "./geometry";
import type { TextFragmentQuery } from "./pdf-backlink-resolve";

/** Highlighted text, possibly spanning pages; one rectangle per text line. */
export interface TextSelection {
  kind: "text";
  text: string;
  pages: SelectedPage[];
}

/** A box dragged over a page, for figures, tables and equations. */
export interface RegionSelection {
  kind: "region";
  page: number;
  rect: PageRect;
  /** The text inside the box, line by line, once read; missing when it has none. */
  text?: string;
  /**
   * True when this region is a mark the context menu was opened on (one of
   * Lumiere's annotations). Edit Note, Change Color and Delete Annotation act
   * on it; a plain text or marquee selection never enables them.
   */
  mark?: boolean;
  /** The mark's note, for Edit Note… to start from; missing when it has none. */
  note?: string;
  /**
   * The mark has a note longer than `MAX_NOTE` (another app's, or the PDF's
   * own), which is not sent: Edit Note… refuses rather than start from an
   * empty box and overwrite it.
   */
  noteTooLong?: true;
}

export type PdfSelection = TextSelection | RegionSelection;

export interface SelectedPage {
  page: number;
  rects: PageRect[];
}

/**
 * How a note's link names the part of a text selection on one page: the words
 * of the text directive (`note-link-passage.ts`). The viewer works it out,
 * for it has the page text, and reports it beside the selection; Copy Link
 * for Notes writes it into the page's link.
 */
export interface PagePassage {
  page: number;
  fragment: TextFragmentQuery;
}

/** Pages whose passage the viewer works out; a longer selection's later pages are linked by page. */
export const MAX_PASSAGE_PAGES = 20;
/** The longest part of a passage the extension takes: it names a few words. */
const MAX_PASSAGE_PART = 2_000;

const MAX_TEXT_LENGTH = 100_000;
/** The longest note a mark reports, and the most the note card lets one hold. */
export const MAX_NOTE = 10_000;
const MAX_PAGES = 500;
const MAX_RECTS_PER_PAGE = 2_000;

export function parseSelection(value: unknown): PdfSelection | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (value.kind === "region") {
    return parseRegionSelection(value);
  }
  return value.kind === "text" ? parseTextSelection(value) : undefined;
}

function parseRegionSelection(
  value: Record<string, unknown>,
): PdfSelection | undefined {
  if (!isPageNumber(value.page) || !isPageRect(value.rect)) {
    return undefined;
  }
  const text =
    typeof value.text === "string"
      ? value.text.trim().slice(0, MAX_TEXT_LENGTH)
      : "";
  return {
    kind: "region",
    page: value.page,
    rect: value.rect,
    ...(text ? { text } : {}),
    ...(value.mark === true ? markFields(value.note, value.noteTooLong) : {}),
  };
}

/** A mark's flag and its note; a note only comes with a mark. */
function markFields(
  note: unknown,
  noteTooLong: unknown,
): { mark: true; note?: string; noteTooLong?: true } {
  if (
    noteTooLong === true ||
    (typeof note === "string" && note.length > MAX_NOTE)
  ) {
    return { mark: true, noteTooLong: true };
  }
  return typeof note === "string" && note.trim()
    ? { mark: true, note }
    : { mark: true };
}

function parseTextSelection(
  value: Record<string, unknown>,
): PdfSelection | undefined {
  const text = typeof value.text === "string" ? value.text.trim() : "";
  if (!text || text.length > MAX_TEXT_LENGTH) {
    return undefined;
  }
  const pages = parseSelectedPages(value.pages);
  return pages ? { kind: "text", text, pages } : undefined;
}

/** One to MAX_PAGES distinct pages, sorted; undefined if any is invalid. */
function parseSelectedPages(value: unknown): SelectedPage[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PAGES) {
    return undefined;
  }
  const pages: SelectedPage[] = [];
  for (const candidate of value as unknown[]) {
    const page = parseSelectedPage(candidate);
    if (!page || pages.some((existing) => existing.page === page.page)) {
      return undefined;
    }
    pages.push(page);
  }
  return pages.sort((left, right) => left.page - right.page);
}

/**
 * The passages a report carries for a text selection: one per page the
 * selection covers, each part bounded text. What is not so is dropped.
 */
export function parsePagePassages(
  value: unknown,
  selection: PdfSelection | null,
): PagePassage[] | undefined {
  if (selection?.kind !== "text" || !Array.isArray(value)) {
    return undefined;
  }
  const passages: PagePassage[] = [];
  for (const candidate of (value as unknown[]).slice(0, MAX_PASSAGE_PAGES)) {
    const passage = parsePagePassage(candidate);
    if (
      passage &&
      selection.pages.some(({ page }) => page === passage.page) &&
      !passages.some(({ page }) => page === passage.page)
    ) {
      passages.push(passage);
    }
  }
  return passages.length > 0 ? passages : undefined;
}

function parsePagePassage(value: unknown): PagePassage | undefined {
  if (!isRecord(value) || !isPageNumber(value.page)) {
    return undefined;
  }
  const { fragment } = value;
  if (!isRecord(fragment) || !isPassagePart(fragment.textStart)) {
    return undefined;
  }
  const { textStart, textEnd, prefix } = fragment;
  if (
    (textEnd !== undefined && !isPassagePart(textEnd)) ||
    (prefix !== undefined && !isPassagePart(prefix))
  ) {
    return undefined;
  }
  return {
    page: value.page,
    fragment: {
      textStart,
      ...(textEnd === undefined ? {} : { textEnd }),
      ...(prefix === undefined ? {} : { prefix }),
    },
  };
}

function isPassagePart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.length <= MAX_PASSAGE_PART
  );
}

/** The pages a selection covers, first to last. */
export function selectedPages(selection: PdfSelection): SelectedPage[] {
  return selection.kind === "text"
    ? selection.pages
    : [{ page: selection.page, rects: [selection.rect] }];
}

function parseSelectedPage(value: unknown): SelectedPage | undefined {
  if (
    !isRecord(value) ||
    !isPageNumber(value.page) ||
    !Array.isArray(value.rects)
  ) {
    return undefined;
  }
  const rects = value.rects as unknown[];
  if (
    rects.length === 0 ||
    rects.length > MAX_RECTS_PER_PAGE ||
    !rects.every(isPageRect)
  ) {
    return undefined;
  }
  return { page: value.page, rects: rects as PageRect[] };
}

/**
 * Selected text as Cmd/Ctrl+C copies it: its lines and paragraphs kept, as
 * any PDF reader copies them, with PDFium's `\r\n` made `\n` and the spaces
 * at line ends dropped. (What the viewer reports to agents is joined into
 * one line instead.) Empty when it is only whitespace.
 */
export function copiedText(lines: string): string {
  return lines
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/u, ""))
    .join("\n")
    .trim();
}

function isPageNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
