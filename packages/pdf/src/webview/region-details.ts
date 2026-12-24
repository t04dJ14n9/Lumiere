import type { PageRef } from "@embedpdf/engine";
import type { Annotation } from "@embedpdf/engine-core/public";
import type { RenderCapability } from "@embedpdf/plugin-render/contract";
import type { PageRect } from "../shared/geometry";
import {
  quoteBoxes,
  readBoxesText,
  readRegionText,
  type RegionPage,
} from "../shared/region-reader";
import type { TextFragmentQuery } from "../shared/pdf-backlink-resolve";
import { readLinesPassage } from "./selection-passages";
import type { TextAccess } from "./text-access";

/** Render regions at twice the page's point size (144 dpi) for legible text… */
const SNAPSHOT_SCALE = 2;
/** …but no larger than this on either side, so the image stays small. */
const MAX_SNAPSHOT_SIDE = 2000;

export interface RegionDetails {
  /** The text inside the region, line by line; empty for a figure. */
  text: string;
  /** A PNG of the region as a data URL, if it could be rendered. */
  image?: string;
  /** How a note's link names a text mark's passage (Copy Link for Notes). */
  passage?: TextFragmentQuery;
}

/** Where a region's text and picture come from; null until the document is ready. */
export interface RegionSource {
  rotation?: 0 | 90 | 180 | 270;
  text: TextAccess | null;
  render: RenderCapability | null;
}

/**
 * What an agent needs to see a dragged region: the text inside it, read
 * character by character, and a PNG snapshot of it for figures and tables.
 * A PDF that forbids copying gives neither text nor snapshot.
 */
export async function readRegionDetails(
  source: RegionSource,
  page: PageRef,
  rect: PageRect,
  /** The mark the region is the box of, for a mark the menu was opened on. */
  mark?: Annotation,
): Promise<RegionDetails> {
  const lines = mark ? quoteBoxes(mark) : [];
  const [text, image, passage] = await Promise.all([
    lines.length
      ? readLines(source.text, page, lines)
      : readText(source.text, page, rect),
    readImage(source, page, rect),
    source.text && lines.length
      ? readLinesPassage(source.text, page, lines)
      : undefined,
  ]);
  return {
    text,
    ...(image ? { image } : {}),
    ...(passage ? { passage } : {}),
  };
}

/** A page of the viewer's text plugin, as `readRegionText` reads it. */
export function regionPage(access: TextAccess, page: PageRef): RegionPage {
  return {
    layout: () => access.layoutOf(page),
    slice: (range) => access.slice(page, range),
  };
}

/** The text inside the region; empty without text access. See `readRegionText`. */
export async function readText(
  access: TextAccess | null,
  page: PageRef,
  rect: PageRect,
): Promise<string> {
  return access ? readRegionText(regionPage(access, page), rect) : "";
}

/**
 * A text mark quotes what is under its lines, on one line as selected text
 * is: the box around them takes in the rest of each line too.
 */
async function readLines(
  access: TextAccess | null,
  page: PageRef,
  lines: PageRect[],
): Promise<string> {
  if (!access) {
    return "";
  }
  const text = await readBoxesText(regionPage(access, page), lines);
  return text.replace(/\s+/gu, " ").trim();
}

async function readImage(
  { render, rotation = 0 }: RegionSource,
  page: PageRef,
  [left, top, right, bottom]: PageRect,
): Promise<string | undefined> {
  try {
    const image = await render?.renderPage(page, {
      rect: { x: left, y: top, width: right - left, height: bottom - top },
      scale: Math.min(
        SNAPSHOT_SCALE,
        MAX_SNAPSHOT_SIDE / Math.max(right - left, bottom - top),
      ),
      rotation,
      format: "png",
      includeAnnotations: true,
    });
    return image ? await dataUrl(await image.blob()) : undefined;
  } catch {
    return undefined;
  }
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(reader.error ?? new Error("Could not read the region snapshot."));
    reader.readAsDataURL(blob);
  });
}
