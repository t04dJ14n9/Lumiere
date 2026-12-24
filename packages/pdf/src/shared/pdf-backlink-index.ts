/**
 * Which of the notes' links open one PDF, and at which page and passage. The
 * links come parsed from the vault index; nothing here reads a note.
 */
import type { ViewRect } from "./geometry";
import {
  normalizePdfKey,
  pdfKeysOfLinkPath,
  type PdfLinkKeys,
} from "./pdf-backlink-key";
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

/** A PDF: a root URI and a path in it, or `""` and an absolute external path. */
export interface PdfFile {
  folder: string;
  path: string;
}

/** A note's Markdown links, each with its destination and its offset. */
export interface LinkingNote {
  noteUri: string;
  /** The note's path in its vault, which a relative link starts from. */
  notePath: string;
  links: readonly { target: string; linkOffset: number }[];
}

/**
 * The links of `notes` that open `pdf`. For a PDF in a vault, `notes` are that
 * vault's and `hasFile` answers for it: a foldered path (`papers/a.pdf`) opens
 * the vault-root file when there is one, else the one beside the note. A PDF
 * outside every workspace folder is named by its absolute path alone.
 * Non-PDF targets and links that name no page are ignored.
 */
export function pdfBacklinkHits(
  pdf: PdfFile,
  notes: readonly LinkingNote[],
  hasFile: (path: string) => boolean,
): PdfBacklinkHit[] {
  const key = normalizePdfKey(pdf.path);
  const opens = ({ pdfKey, fallbackKey, externalKey }: PdfLinkKeys) =>
    pdf.folder
      ? pdfKey === key || (fallbackKey === key && !hasFile(pdfKey))
      : externalKey === key;
  return notes.flatMap(({ noteUri, notePath, links }) =>
    links.flatMap(({ target, linkOffset }) => {
      const link = readPdfLink(target, notePath);
      return link && opens(link.keys)
        ? [{ noteUri, notePath, linkOffset, pdfKey: key, ...link.place }]
        : [];
    }),
  );
}

/** The PDF a destination names, from a note at `notePath`, and the place in it. */
function readPdfLink(
  target: string,
  notePath: string,
):
  | {
      keys: PdfLinkKeys;
      place: Pick<PdfBacklinkHit, "page" | "textFragment" | "viewRect">;
    }
  | undefined {
  const hash = target.indexOf("#");
  const pathPart = hash >= 0 ? target.slice(0, hash) : target;
  if (hash < 0 || !/\.pdf$/iu.test(pathPart)) {
    return undefined;
  }
  const keys = pdfKeysOfLinkPath(pathPart, notePath);
  const { page, textFragment, viewRect } = parsePdfDeepLinkFragment(
    target.slice(hash + 1),
  );
  if (!keys || !page) {
    return undefined;
  }
  return {
    keys,
    place: {
      page,
      ...(textFragment ? { textFragment } : {}),
      ...(viewRect ? { viewRect } : {}),
    },
  };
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
