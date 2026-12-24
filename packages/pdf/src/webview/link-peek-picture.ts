import type { PageRef } from "@embedpdf/engine";
import type { RenderCapability } from "@embedpdf/plugin-render/contract";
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
  view: { width: number; height: number };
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
    private readonly text: Pick<TextAccess, "layoutOf">,
  ) {}

  /** Undefined when cancelled, or when the page cannot be drawn. Never rejects. */
  async draw(
    request: PeekRequest,
    signal: AbortSignal,
  ): Promise<PeekPicture | undefined> {
    const key = JSON.stringify({ ...request, page: request.page.ref });
    const kept = this.pictures.get(key);
    if (kept) {
      return kept;
    }
    try {
      const picture = await this.drawNew(request, signal);
      if (picture) {
        this.pictures.set(key, picture);
      }
      return picture;
    } catch {
      return undefined;
    }
  }

  dispose(): void {
    this.pictures.clear();
  }

  private async drawNew(
    { page, point, scale, dpr, view }: PeekRequest,
    signal: AbortSignal,
  ): Promise<PeekPicture | undefined> {
    const { rect, shown } = peekCrop({
      size: page.size,
      rotation: page.rotation,
      point,
      chars: await this.charsOf(page.ref),
    });
    if (signal.aborted) {
      return undefined;
    }
    const fit = Math.min(
      Math.max(1, scale),
      Math.min(MAX_WIDTH, view.width - VIEW_MARGIN) / shown.width,
      (view.height * MAX_HEIGHT_PART) / shown.height,
    );
    const width = Math.round(shown.width * fit);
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
    return { url, revoke, width, height: Math.round(shown.height * fit) };
  }

  /** A PDF that forbids reading its text is cropped across the whole page. */
  private async charsOf(page: PageRef) {
    try {
      const boxes = charBounds(await this.text.layoutOf(page));
      return boxes.filter((box) => box !== undefined);
    } catch {
      return [];
    }
  }
}
