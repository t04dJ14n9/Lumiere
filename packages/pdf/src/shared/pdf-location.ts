/**
 * Locations inside a PDF and the link format that carries them.
 *
 * A location is written as a URL fragment using the `page` and `viewrect`
 * parameters of RFC 8118 (the `application/pdf` media type), for example
 *
 *     paper.pdf#page=3&viewrect=72,83,134,21
 *
 * Agents can read such a link without tools, and the extension can open it.
 */
import type { ViewRect } from "./geometry";

export interface PdfLocation {
  /** 1-based page number. */
  page: number;
  /** A box on that page, in points from its top-left corner. */
  viewRect?: ViewRect;
}

/** `page=3&viewrect=72,83,134,21`, rounded to a tenth of a point. */
export function formatLocationFragment(location: PdfLocation): string {
  const parts = [`page=${location.page}`];
  if (location.viewRect) {
    const { left, top, width, height } = location.viewRect;
    parts.push(
      `viewrect=${[left, top, width, height].map(roundToTenth).join(",")}`,
    );
  }
  return parts.join("&");
}

/**
 * Split a link fragment at its text-fragment directive. A note's passage
 * link is `page=3:~:text=…` (the WICG form: the directive follows the
 * fragment it belongs to): the part before `:~:` is the PDF location, the
 * rest is the Chrome directive. Older links have a second `#` in front
 * (`page=3#:~:text=…`), which is dropped. Every reader of such a link must
 * split here first, or the directive ends up inside the `page` value.
 */
export function splitFragmentDirective(fragment: string): {
  location: string;
  directive?: string;
} {
  const cleaned = fragment.replace(/^#/, "");
  const at = cleaned.indexOf(":~:");
  return at < 0
    ? { location: cleaned }
    : {
        location: cleaned.slice(0, at).replace(/#$/, ""),
        directive: cleaned.slice(at),
      };
}

/**
 * Read a location from a link fragment, ignoring a trailing `:~:text=…`
 * directive (with or without the `#` older links put before it). Unknown parameters are ignored; an invalid page makes the whole
 * fragment invalid, an invalid box is dropped.
 */
export function parseLocationFragment(
  fragment: string,
): PdfLocation | undefined {
  const parameters = new Map<string, string>();
  for (const part of splitFragmentDirective(fragment).location.split("&")) {
    const separator = part.indexOf("=");
    if (separator > 0) {
      const key = part.slice(0, separator).toLowerCase();
      if (key !== "page" && key !== "viewrect") {
        continue;
      }
      try {
        parameters.set(key, decodeURIComponent(part.slice(separator + 1)));
      } catch {
        // Malformed escapes invalidate this value, never the command opening
        // the link. A bad page rejects the location; a bad box is dropped.
        parameters.set(key, "");
      }
    }
  }
  const page = Number(parameters.get("page"));
  if (!Number.isSafeInteger(page) || page < 1) {
    return undefined;
  }
  const viewRect = parseViewRect(parameters.get("viewrect"));
  return viewRect ? { page, viewRect } : { page };
}

/** Validate an extension command's location using the same rules as a link. */
export function parsePdfLocation(value: unknown): PdfLocation | undefined {
  if (typeof value === "string") {
    return parseLocationFragment(value);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  const { page, viewRect } = value as Record<string, unknown>;
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1) {
    return undefined;
  }
  const rectangle = validatedViewRect(viewRect);
  return rectangle ? { page, viewRect: rectangle } : { page };
}

/** A link to `location` in the PDF at `path` (a path or URL, used as given). */
export function pdfLink(path: string, location: PdfLocation): string {
  return `${path}#${formatLocationFragment(location)}`;
}

/**
 * The link in text a reader pasted: the `@path#page=N` locator Copy Link for
 * Agent writes first (the first one, if there are several), a bare link or
 * path, `<link>`, or a Markdown link `[label](link)` or `[label](<link>)`
 * (the first link, if there are several).
 */
export function extractPdfLink(text: string): string {
  const locator = /^\s*@(\S+)/u.exec(text);
  if (locator) {
    return locator[1]!;
  }
  const markdown = /\]\(<([^>]+)>\)/.exec(text) ?? /\]\(([^)\n]+)\)/.exec(text);
  const link = markdown
    ? markdown[1]!
    : text.trim().replace(/^sources?:\s*/i, "");
  return link.trim().replace(/^<(.*)>$/, "$1");
}

/**
 * Copy link writes a Markdown destination, so `my paper.pdf` arrives as
 * `my%20paper.pdf`; a path typed into the prompt is as it is on disk. Try the
 * decoded reading first, and the text as given for a file named with a literal
 * `%20`: only a reading that is a PDF opens.
 */
export function pdfPathReadings(file: string): string[] {
  try {
    const decoded = decodeURIComponent(file);
    return decoded === file ? [file] : [decoded, file];
  } catch {
    return [file];
  }
}

function parseViewRect(value: string | undefined): ViewRect | undefined {
  if (!value) {
    return undefined;
  }
  const parts = value.split(",");
  if (parts.some((part) => !part.trim())) {
    return undefined;
  }
  const numbers = parts.map(Number);
  if (numbers.length !== 4 || !numbers.every(Number.isFinite)) {
    return undefined;
  }
  const [left, top, width, height] = numbers as [
    number,
    number,
    number,
    number,
  ];
  return validatedViewRect({ left, top, width, height });
}

function validatedViewRect(value: unknown): ViewRect | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  const { left, top, width, height } = value as Record<string, unknown>;
  if (
    typeof left !== "number" ||
    typeof top !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number"
  ) {
    return undefined;
  }
  if (
    ![left, top, width, height, left + width, top + height].every(
      Number.isFinite,
    )
  ) {
    return undefined;
  }
  if (left < 0 || top < 0 || width <= 0 || height <= 0) {
    return undefined;
  }
  return { left, top, width, height };
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}
