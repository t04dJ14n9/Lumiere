/**
 * What a link to a PDF says about where in it, read from the link's fragment
 * (the text after the first `#`, as written): `page=3`, `page=3&viewrect=…`
 * and Lumiere PDF's passage links, `page=3#:~:text=…`. The same rules as
 * Lumiere PDF reads them with (`pdf-location.ts`, `text-fragment.ts` in its
 * `shared/`); the packages do not import each other, so this is a copy of
 * the small part a note's views need.
 */
export interface PdfLinkFragment {
  /** 1-based page, when the link names one. */
  page?: number;
  /** The quoted passage of a `:~:text=` directive, on one line. */
  quote?: string;
}

export function parsePdfLinkFragment(fragment: string): PdfLinkFragment {
  const at = fragment.indexOf("#:~:");
  const location = at < 0 ? fragment : fragment.slice(0, at);
  const page = pageOf(location);
  const quote = at < 0 ? undefined : quoteOf(fragment.slice(at + 1));
  return {
    ...(page === undefined ? {} : { page }),
    ...(quote === undefined ? {} : { quote }),
  };
}

function pageOf(location: string): number | undefined {
  let value: string | undefined;
  for (const part of location.split("&")) {
    const separator = part.indexOf("=");
    if (separator > 0 && part.slice(0, separator).toLowerCase() === "page") {
      value = decoded(part.slice(separator + 1)) ?? "";
    }
  }
  const page = Number(value);
  return value !== undefined && Number.isSafeInteger(page) && page >= 1
    ? page
    : undefined;
}

/**
 * The first `text=` of a directive, `[prefix-,]textStart[,textEnd][,-suffix]`.
 * The parts are split at the raw `,` and `-` before decoding, so an encoded
 * `%2C` or `%2D` is text. A passage with an end reads `start … end`.
 */
function quoteOf(directive: string): string | undefined {
  if (!directive.startsWith(":~:")) {
    return undefined;
  }
  const text = directive
    .slice(":~:".length)
    .split("&")
    .find((part) => part.startsWith("text="));
  const parts = text?.slice("text=".length).split(",") ?? [];
  const prefix = parts[0]?.endsWith("-") ? parts.shift()!.slice(0, -1) : "";
  const suffix = parts.at(-1)?.startsWith("-") ? parts.pop()!.slice(1) : "";
  const [start, end, ...rest] = parts;
  if (!start || rest.length > 0 || end === "") {
    return undefined;
  }
  const words = [start, end ?? "", prefix, suffix].map(decoded);
  if (words.includes(undefined)) {
    return undefined;
  }
  const quote = [words[0], words[1]].filter(Boolean).join(" … ");
  return quote.replace(/\s+/gu, " ").trim() || undefined;
}

function decoded(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}
