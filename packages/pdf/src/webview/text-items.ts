import type { PageRef } from "@embedpdf/react/runtime";
import type { PdfPlace } from "../shared/pdf-location";

/**
 * The numbers Obsidian names a range of a page's characters by (`selection=`
 * in a link), or undefined when they cannot be told.
 */
export async function selectionNumbers(
  _page: PageRef,
  _range: { start: number; end: number },
): Promise<PdfPlace["selection"]> {
  return undefined;
}
