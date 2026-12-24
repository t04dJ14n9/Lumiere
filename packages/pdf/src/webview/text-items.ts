import type { PageRef } from "@embedpdf/react/runtime";
import type { PdfPlace } from "../shared/pdf-location";
import { selectionOfRange } from "../shared/selection-map";
import { openPlaceSource } from "./place-source";

/**
 * The numbers Obsidian names a range of a page's characters by (`selection=`
 * in a link), or undefined when they cannot be told. `range` is the engine's
 * characters `[start, end)` of the page.
 */
export async function selectionNumbers(
  page: PageRef,
  range: { start: number; end: number },
): Promise<PdfPlace["selection"]> {
  const source = openPlaceSource();
  if (!source) {
    return undefined;
  }
  try {
    const map = await source.itemMap(page);
    return selectionOfRange(map, range.start, range.end);
  } catch {
    return undefined;
  }
}
