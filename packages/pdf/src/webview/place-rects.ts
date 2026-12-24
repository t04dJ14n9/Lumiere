/**
 * The one reading of where a link's place is on its page, for the painted
 * highlight and for the arrival by a click.
 */
import type { PageRef } from "@embedpdf/react/runtime";
import type { ResolvedPlace } from "../shared/backlink-groups";
import type { CropBox } from "../shared/item-map";
import { joinLines, type SegmentRect } from "../shared/line-rects";
import type { PdfBacklinkHit } from "../shared/pdf-backlink-index";
import { clipToPage, userRectBox, viewRectBox } from "../shared/place-boxes";
import type { PdfPlace } from "../shared/pdf-location";
import { selectionPlace } from "../shared/selection-map";
import { backlinkRects, segmentRects } from "./backlink-rects";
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
  const lines = joinLines(
    chars.ranges.flatMap((range) => segmentRects(layout, range)),
  );
  // The line the selection starts in comes first, to be scrolled to.
  const [start] = segmentRects(layout, { start: chars.first, count: 1 });
  const rects = start
    ? [
        ...lines.filter((line) => holds(line, start)),
        ...lines.filter((line) => !holds(line, start)),
      ]
    : lines;
  return rects.length > 0 ? { rects } : undefined;
};

function holds(line: SegmentRect, { x, y, w, h }: SegmentRect): boolean {
  const middle = { x: x + w / 2, y: y + h / 2 };
  return (
    middle.x >= line.x &&
    middle.x <= line.x + line.w &&
    middle.y >= line.y &&
    middle.y <= line.y + line.h
  );
}

const annotation: Resolve = async (source, page, { annotation }) => {
  const crop = annotation ? source.crop(page) : undefined;
  if (!annotation || !crop) {
    return undefined;
  }
  const rect = await source.annotationRect(page, annotation);
  return rect && boxed(userRectBox(rect, crop), crop);
};

const rect: Resolve = async (source, page, { rect }) => {
  const crop = rect ? source.crop(page) : undefined;
  return rect && crop && boxed(userRectBox(rect, crop), crop);
};

const viewRect: Resolve = async (source, page, { viewRect }) => {
  const crop = viewRect ? source.crop(page) : undefined;
  return viewRect && crop && boxed(viewRectBox(viewRect), crop);
};

function boxed(box: SegmentRect, crop: CropBox): PlacedRects | undefined {
  const onPage = clipToPage(box, crop);
  return onPage && { rects: [onPage], outline: true };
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

/**
 * The places of a page's links. `paint` gets all that are found so far, in
 * the links' order, so one that waits for PDF.js holds no other back; the
 * last call has them all.
 */
export async function resolvePlaces({
  source,
  page,
  hits,
  paint,
}: {
  source: PlaceSource;
  page: PageRef;
  hits: readonly PdfBacklinkHit[];
  paint: (places: ResolvedPlace[]) => void;
}): Promise<void> {
  const found: ResolvedPlace[][] = hits.map(() => []);
  await Promise.all(
    hits.map(async (hit, index) => {
      const place = await placeRects(source, page, hit);
      if (place) {
        found[index] = [{ hit, ...place }];
        paint(found.flat());
      }
    }),
  );
  // Also when none is found: what was painted for other links goes.
  paint(found.flat());
}

/** Whether a link names a place at all, and not only its page. */
export function namesPlace(place: PdfPlace): boolean {
  const { textFragment, selection, annotation, rect, viewRect } = place;
  return Boolean(
    textFragment?.textStart || selection || annotation || rect || viewRect,
  );
}
