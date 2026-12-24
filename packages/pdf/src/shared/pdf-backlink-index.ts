/**
 * The page and passage each of the notes' links to one PDF names. The links
 * come parsed from the vault index; nothing here reads a note.
 */
import type { ViewRect } from "./geometry";
import type { TextFragmentQuery } from "./pdf-backlink-resolve";
import { parsePdfDeepLinkFragment } from "./text-fragment";

export interface PdfBacklinkHit {
  noteUri: string;
  notePath: string;
  linkOffset: number;
  /** The PDF this link opens, as a path in the note's vault. */
  pdfKey: string;
  page: number;
  textFragment?: TextFragmentQuery;
  viewRect?: ViewRect;
}

/** A note's Markdown links, each with its destination and its offset. */
export interface LinkingNote {
  noteUri: string;
  notePath: string;
  links: readonly { target: string; linkOffset: number }[];
}

/** The hits of `notes`' links, all to `pdf`. One that names no page has none. */
export function pdfBacklinkHits(
  pdf: string,
  notes: readonly LinkingNote[],
): PdfBacklinkHit[] {
  return notes.flatMap(({ noteUri, notePath, links }) =>
    links.flatMap(({ target, linkOffset }) => {
      const place = placeOf(target);
      return place
        ? [{ noteUri, notePath, linkOffset, pdfKey: pdf, ...place }]
        : [];
    }),
  );
}

/**
 * The same for a PDF outside every workspace folder, at the disk path `pdf`:
 * no vault lists it, so of all the notes' links those that name it are its
 * absolute path (`/Users/me/a.pdf`, `C:/a.pdf`) or its `file:` URL.
 */
export function outsidePdfHits(
  pdf: string,
  notes: readonly LinkingNote[],
): PdfBacklinkHit[] {
  return pdfBacklinkHits(
    pdf,
    notes.map((note) => ({
      ...note,
      links: note.links.filter(({ target }) => diskPathOf(target) === pdf),
    })),
  );
}

function placeOf(
  target: string,
): Pick<PdfBacklinkHit, "page" | "textFragment" | "viewRect"> | undefined {
  const hash = target.indexOf("#");
  const { page, textFragment, viewRect } =
    hash < 0 ? {} : parsePdfDeepLinkFragment(target.slice(hash + 1));
  return page
    ? {
        page,
        ...(textFragment ? { textFragment } : {}),
        ...(viewRect ? { viewRect } : {}),
      }
    : undefined;
}

/** The disk path a destination names, with `/` separators. */
function diskPathOf(target: string): string | undefined {
  const path = target.split("#", 1)[0]!;
  try {
    return /^file:/iu.test(path)
      ? decodeURIComponent(new URL(path).pathname).replace(
          /^\/([a-z]:\/)/iu,
          "$1",
        )
      : decodeURIComponent(path).replaceAll("\\", "/");
  } catch {
    // A stray `%` in a hand-written link is part of the name.
    return path;
  }
}

const MAX_HITS = 10_000;
const MAX_STRING = 8_192;

/** Validate host→viewer `pdfBacklinks.hits` from an untrusted channel. */
export function parsePdfBacklinkHits(
  value: unknown,
): PdfBacklinkHit[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const hits: PdfBacklinkHit[] = [];
  for (const item of value.slice(0, MAX_HITS)) {
    const hit = parsePdfBacklinkHit(item);
    if (hit) {
      hits.push(hit);
    }
  }
  return hits;
}

function parsePdfBacklinkHit(value: unknown): PdfBacklinkHit | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  const fields = value as Record<string, unknown>;
  const required = parseRequiredHitFields(fields);
  if (!required) {
    return undefined;
  }
  const optionals = parseOptionalHitFields(fields);
  return optionals ? { ...required, ...optionals } : undefined;
}

function parseRequiredHitFields(
  fields: Record<string, unknown>,
): Omit<PdfBacklinkHit, "textFragment" | "viewRect"> | undefined {
  if (
    !isBoundedString(fields.noteUri) ||
    !isBoundedString(fields.notePath) ||
    !isBoundedString(fields.pdfKey) ||
    typeof fields.linkOffset !== "number" ||
    !Number.isSafeInteger(fields.linkOffset) ||
    fields.linkOffset < 0 ||
    typeof fields.page !== "number" ||
    !Number.isSafeInteger(fields.page) ||
    fields.page < 1
  ) {
    return undefined;
  }
  return {
    noteUri: fields.noteUri,
    notePath: fields.notePath,
    linkOffset: fields.linkOffset,
    pdfKey: fields.pdfKey,
    page: fields.page,
  };
}

function parseOptionalHitFields(
  fields: Record<string, unknown>,
): Pick<PdfBacklinkHit, "textFragment" | "viewRect"> | undefined {
  const out: Pick<PdfBacklinkHit, "textFragment" | "viewRect"> = {};
  if (fields.textFragment !== undefined) {
    const textFragment = parseTextFragmentField(fields.textFragment);
    if (textFragment === undefined) {
      return undefined;
    }
    out.textFragment = textFragment;
  }
  if (fields.viewRect !== undefined) {
    const viewRect = parseViewRectField(fields.viewRect);
    if (!viewRect) {
      return undefined;
    }
    out.viewRect = viewRect;
  }
  return out;
}

/** `textStart`, and each of `textEnd`, `prefix` and `suffix` a link names. */
function parseTextFragmentField(value: unknown): TextFragmentQuery | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const { textStart, ...optional } = value as Record<string, unknown>;
  if (!isBoundedString(textStart)) {
    return undefined;
  }
  const query: TextFragmentQuery = { textStart };
  for (const key of ["textEnd", "prefix", "suffix"] as const) {
    const part = optional[key];
    if (part === undefined) {
      continue;
    }
    if (!isBoundedString(part)) {
      return undefined;
    }
    query[key] = part;
  }
  return query;
}

function parseViewRectField(value: unknown): ViewRect | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const { left, top, width, height } = value as Record<string, unknown>;
  if (
    ![left, top, width, height].every(
      (n) => typeof n === "number" && Number.isFinite(n),
    ) ||
    (width as number) <= 0 ||
    (height as number) <= 0
  ) {
    return undefined;
  }
  return {
    left: left as number,
    top: top as number,
    width: width as number,
    height: height as number,
  };
}

function isBoundedString(value: unknown): value is string {
  return (
    typeof value === "string" && value.length > 0 && value.length <= MAX_STRING
  );
}
