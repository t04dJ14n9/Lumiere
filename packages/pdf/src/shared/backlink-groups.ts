import type { SegmentRect } from "./line-rects";
import type { PdfBacklinkHit } from "./pdf-backlink-index";

/** Where one link's place is on the page: lines of text to fill, or a box to outline. */
export interface ResolvedPlace {
  hit: PdfBacklinkHit;
  rects: SegmentRect[];
  outline?: boolean;
}

/** One highlight, and every link in the notes that names exactly its place. */
export interface BacklinkGroup extends Omit<ResolvedPlace, "hit"> {
  key: string;
  hits: readonly [PdfBacklinkHit, ...PdfBacklinkHit[]];
  /** The first colour one of the links gives, as it is written. */
  color?: string;
}

/**
 * The places of a page's links as the highlights to draw: links to one place
 * share a highlight, so it is drawn once and leads to each of its notes.
 */
export function groupPlaces(places: readonly ResolvedPlace[]): BacklinkGroup[] {
  const groups = new Map<string, BacklinkGroup>();
  for (const { hit, rects, outline } of places) {
    const key = JSON.stringify([rects.map(cornersOf), outline]);
    const group = groups.get(key);
    const color = group?.color ?? hit.color;
    groups.set(key, {
      key,
      rects,
      hits: group ? [...group.hits, hit] : [hit],
      ...(outline ? { outline } : {}),
      ...(color === undefined ? {} : { color }),
    });
  }
  return [...groups.values()];
}

/** To the point: two ways to name one passage can differ by a fraction. */
function cornersOf({ x, y, w, h }: SegmentRect): number[] {
  return [x, y, x + w, y + h].map(Math.round);
}
