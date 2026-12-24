import { charRangeForTextOffsets, type PageRef } from "@embedpdf/engine";
import type { RenderCapability } from "@embedpdf/plugin-render/contract";
import type { PageRect } from "../shared/geometry";
import { peekCrop, type PeekPoint, type Turn } from "../shared/link-peek";
import { RecentCache } from "../shared/recent-cache";
import { charBounds } from "../shared/text-boxes";
import type { TextAccess } from "./text-access";

/** Pictures kept, so going back to a link draws nothing. */
const KEPT_PICTURES = 12;
/** The card is at most this wide, and this much of the viewer high (CSS px). */
const MAX_WIDTH = 640;
const MAX_HEIGHT_PART = 0.6;
/** Room left between the card and the viewer's sides. */
const VIEW_MARGIN = 32;
/** The card's height over its picture: page number, borders and gap. */
const CARD_EXTRA = 32;

export interface PeekPage {
  ref: PageRef;
  size: { width: number; height: number };
  rotation: Turn;
}

export interface PeekRequest {
  page: PeekPage;
  point: PeekPoint;
  /** CSS pixels per point of the pages now, so the crop reads at their size. */
  scale: number;
  dpr: number;
  /** The viewer's size. */
  view: { width: number; height: number };
  /** The height free above or below the link, whichever is more. */
  room: number;
  /** The page colours the engine draws in. */
  colors: string;
}

export interface PeekPicture {
  url: string;
  /** CSS pixels. */
  width: number;
  height: number;
  revoke(): void;
}

/** The pictures of link destinations, drawn by the engine that draws the pages. */
export class PeekPictures {
  private readonly pictures = new RecentCache<string, PeekPicture>(
    KEPT_PICTURES,
    (_key, picture) => picture.revoke(),
  );

  constructor(
    private readonly render: Pick<RenderCapability, "renderPage">,
    private readonly text: Pick<TextAccess, "layoutOf" | "textOf">,
  ) {}

  /** Undefined when cancelled, or when the page cannot be drawn. Never rejects. */
  async draw(
    request: PeekRequest,
    signal: AbortSignal,
  ): Promise<PeekPicture | undefined> {
    try {
      return await this.drawCrop(request, signal);
    } catch {
      return undefined;
    }
  }

  dispose(): void {
    this.pictures.clear();
  }

  private async drawCrop(
    { page, point, scale, dpr, view, room, colors }: PeekRequest,
    signal: AbortSignal,
  ): Promise<PeekPicture | undefined> {
    const { rect, shown } = peekCrop({
      size: page.size,
      rotation: page.rotation,
      point,
      ...(await this.textAt(page.ref, point)),
    });
    if (signal.aborted) {
      return undefined;
    }
    const fit = Math.min(
      Math.max(1, scale),
      Math.min(MAX_WIDTH, view.width - VIEW_MARGIN) / shown.width,
      Math.min(view.height * MAX_HEIGHT_PART, room - CARD_EXTRA) / shown.height,
    );
    const width = Math.round(shown.width * fit);
    const height = Math.round(shown.height * fit);
    // By what is drawn, so the same place met with other room is kept.
    const key = JSON.stringify([page.ref, rect, width, dpr, colors]);
    const kept = this.pictures.get(key);
    if (kept) {
      return kept;
    }
    const [left, top, right, bottom] = rect;
    const image = await this.render.renderPage(page.ref, {
      rect: { x: left, y: top, width: right - left, height: bottom - top },
      width: Math.round(width * dpr),
      rotation: page.rotation,
      includeAnnotations: true,
      signal,
    });
    const { url, revoke } = await image.objectUrl();
    if (signal.aborted) {
      revoke();
      return undefined;
    }
    const picture = { url, revoke, width, height };
    this.pictures.set(key, picture);
    return picture;
  }

  /** A PDF that forbids reading its text is cropped across the whole page. */
  private async textAt(page: PageRef, point: PeekPoint) {
    try {
      const boxes = charBounds(await this.text.layoutOf(page));
      const text = await this.text.textOf(page);
      return {
        chars: boxes.filter((box) => box !== undefined),
        caption: captionStarts(text)
          .map((char) => boxes[char])
          .find((box) => box && isAt(box, point)),
      };
    } catch {
      return { chars: [] };
    }
  }
}

/** The characters that "Figure 2", "Fig. 2" or "图 2" starts a line with. */
function captionStarts(
  text: Awaited<ReturnType<TextAccess["textOf"]>>,
): number[] {
  return [
    ...text.text.matchAll(
      /(?<=^|[\r\n])\s*(?=(?:fig(?:ure|\.)?|[图圖])\s*\d)/giu,
    ),
  ].map(
    ({ index, 0: blank }) =>
      charRangeForTextOffsets(text, { start: index + blank.length, count: 1 })
        .start,
  );
}

/** Points a caption's first line can be from where a link to it points. */
const CAPTION_ABOVE = 6;
const CAPTION_BELOW = 20;

function isAt([left, top]: PageRect, { x, y }: PeekPoint): boolean {
  return (
    y !== undefined &&
    top > y - CAPTION_ABOVE &&
    top < y + CAPTION_BELOW &&
    // The other column's caption can be at the same height.
    (!x || Math.abs(left - x) < 200)
  );
}
