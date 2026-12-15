import { parsePdfDeepLinkFragment } from "./text-fragment";

/**
 * What a note's link to a PDF says about where in it: the page, and the
 * passage the link quotes on one line (`start … end` when it quotes from one
 * point to another). The Backlinks view lists a PDF's links with this, so it
 * reads a link exactly as the viewer opens it: whichever form the directive
 * is written in, and what the viewer ignores, it ignores.
 */
export function readPdfLinkFragment(fragment: string): {
  page?: number;
  quote?: string;
} {
  const { page, textFragment } = parsePdfDeepLinkFragment(fragment);
  const quote = [textFragment?.textStart, textFragment?.textEnd]
    .filter(Boolean)
    .join(" … ")
    .replace(/\s+/gu, " ")
    .trim();
  return {
    ...(page === undefined ? {} : { page }),
    ...(quote ? { quote } : {}),
  };
}
