/**
 * The one reading of where a link's place is on its page, for the painted
 * highlight and for the arrival by a click.
 */
import type { PageRef } from "@embedpdf/react/runtime";
import type { SegmentRect } from "../shared/line-rects";
import { userRectBox, viewRectBox } from "../shared/place-boxes";
import type { PdfPlace } from "../shared/pdf-location";
import { selectionPlace } from "../shared/selection-map";
import { backlinkRects } from "./backlink-rects";
import type { PlaceSource } from "./place-source";

export interface PlacedRects {
  /** Lines of text, or one box; the first is where to scroll. */
  rects: SegmentRect[];
  /** A box, drawn by its edge. */
  outline?: boolean;
}

type Resolve = (
  source: PlaceSource,
  page: PageRef,
  place: PdfPlace,
) => Promise<PlacedRects | undefined>;

const passage: Resolve = async (source, page, { textFragment }) => {
  if (!textFragment) {
    return undefined;
  }
  const [text, layout] = await Promise.all([
    source.textOf(page),
    source.layoutOf(page),
  ]);
  const rects = backlinkRects(text, layout, textFragment);
  return rects && { rects };
};

const selection: Resolve = async (source, page, { selection }) => {
  if (!selection) {
    return undefined;
  }
  const chars = selectionPlace(await source.itemMap(page), selection);
  if (!chars) {
    return undefined;
  }
  const layout = await source.layoutOf(page);
  // The range the selection starts in comes first, to be scrolled to.
  const isStart = ({ start, count }: { start: number; count: number }) =>
    chars.first >= start && chars.first < start + count;
  const rects = [
    ...chars.ranges.filter(isStart),
    ...chars.ranges.filter((range) => !isStart(range)),
  ].flatMap((range) =>
    layout.segments(range).map(({ rect }) => ({
      x: rect.x,
      y: rect.y,
      w: rect.width,
      h: rect.height,
    })),
  );
  return rects.length > 0 ? { rects } : undefined;
};

const annotation: Resolve = async (source, page, { annotation }) => {
  const crop = annotation ? source.crop(page) : undefined;
  if (!annotation || !crop) {
    return undefined;
  }
  const rect = await source.annotationRect(page, annotation);
  return rect && boxed(userRectBox(rect, crop));
};

const rect: Resolve = async (source, page, { rect }) => {
  const crop = rect ? source.crop(page) : undefined;
  return rect && crop && boxed(userRectBox(rect, crop));
};

const viewRect: Resolve = async (_source, _page, { viewRect }) =>
  viewRect && boxed(viewRectBox(viewRect));

function boxed(box: SegmentRect): PlacedRects {
  return { rects: [box], outline: true };
}

/** In this order, the first that resolves wins: the passage's words need no PDF.js. */
const RESOLVERS = [passage, selection, annotation, rect, viewRect];

/**
 * The place on the page, or undefined when nothing the link names is there.
 * A way that fails (PDF.js would not load, copy forbidden) gives way to the next.
 */
export async function placeRects(
  source: PlaceSource,
  page: PageRef,
  place: PdfPlace,
): Promise<PlacedRects | undefined> {
  for (const resolve of RESOLVERS) {
    const found = await resolve(source, page, place).catch(() => undefined);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** Whether a link names a place at all, and not only its page. */
export function namesPlace(place: PdfPlace): boolean {
  const { textFragment, selection, annotation, rect, viewRect } = place;
  return Boolean(
    textFragment?.textStart || selection || annotation || rect || viewRect,
  );
}
