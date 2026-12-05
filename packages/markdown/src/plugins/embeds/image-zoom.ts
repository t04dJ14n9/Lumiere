import type { RenderPass } from "../render/api";
import { ZOOM_DEFAULT, isUnzoomed } from "../../shared/zoom";
import type { ZoomStore } from "../../shared/zoom-store";
import {
  imageBaseWidth,
  imageZoomStyle,
  zoomBarFits,
  zoomBarRoom,
} from "../../shared/zoom-width";
import { bindZoom, type ZoomSurface } from "../../webview/ui/zoom-binding";
import { createZoomControls } from "../../webview/ui/zoom-controls";
import { invalidateWidgetHeight } from "../../webview/ui/widget-measure";
import type { ZoomWheel } from "../../webview/ui/zoom-wheel";

/** What the plugin zooms its images with: the note's zooms and the wheel that reaches them. */
export interface ImageZooms {
  store: ZoomStore;
  wheel: ZoomWheel;
}

export interface ImageZoom {
  zooms: ImageZooms;
  /** The render pass the image belongs to. */
  pass: Pick<RenderPass, "container" | "measure">;
  host: HTMLElement;
  image: HTMLImageElement;
  /** The frosted bar that holds the image's Inspect button. */
  actions: HTMLElement;
  /** The image's link and written size (`imageZoomKey`). */
  key: string;
  signal: AbortSignal;
}

/**
 * On an image while it is zoomed: its size keys then step from the width it
 * shows, which its written size no longer says (`image-selection.ts`).
 */
export const ZOOMED_IMAGE = "data-zoomed";

/** Live Preview's own blocks and lines: a hover preview has no zoom. */
const LIVE_PREVIEW = ".hybrid-block, .md-inline-render";

/** The width written in the source: `|300` in a wikilink or in a Markdown alt both set the width attribute. */
function writtenWidth(image: HTMLImageElement): number | undefined {
  const width = Number(image.getAttribute("width"));
  return width > 0 ? width : undefined;
}

/**
 * Zoom an image drawn in the note: the buttons join its Inspect button, and
 * Ctrl or Cmd with the wheel zooms it in place. The zoom multiplies the size
 * the image shows (its written size, or its own, within the column). It is
 * a view of the note for its session: the source, and the size keys that
 * write it, are not touched.
 */
export function bindImageZoom(options: ImageZoom): void {
  const { zooms, pass, host, image, actions, key, signal } = options;
  if (!pass.container.closest(LIVE_PREVIEW)) {
    return;
  }
  const authorWidth = writtenWidth(image);
  const surface = imageSurface({
    host,
    image,
    container: pass.container,
    authorWidth,
    store: zooms.store,
    key,
  });
  const controls = createZoomControls(
    host.ownerDocument,
    zooms.store.zoomOf(key),
  );
  actions.prepend(controls.element);
  const wheel = bindZoom({
    store: zooms.store,
    key,
    surface,
    controls,
    measure: pass.measure,
    signal,
  });
  zooms.wheel.register(host, wheel, signal);
  // The host may stay for another image (an embed shown again): leave it as drawn.
  signal.addEventListener("abort", () => surface.apply(ZOOM_DEFAULT, false), {
    once: true,
  });
  const percent = zooms.store.zoomOf(key);
  if (isUnzoomed(percent)) {
    // The zoomed case drew it above; this only says whether the bar fits.
    surface.apply(percent, false);
  }
  if (!image.complete) {
    // Its own size is known once it loads; until then there is nothing to scale.
    image.addEventListener(
      "load",
      () => {
        const zoom = zooms.store.zoomOf(key);
        surface.apply(zoom, false);
        if (!isUnzoomed(zoom)) {
          invalidateWidgetHeight(image);
          pass.measure();
        }
      },
      { once: true, signal },
    );
  }
}

/**
 * The host's width and the image's are set, and the image's cap lifted, only
 * while the zoom is not 100 %. At 100 % the styles are not there at all.
 *
 * The width at 100 % is measured once, when the reader first leaves 100 %
 * (the only layout read, and none while the note is drawn) and kept in the
 * store with the zoom, so an image drawn again while it stays zoomed (a
 * remounted widget) is zoomed from the same width. It is forgotten on return
 * to 100 %, so a later resize or edited size is measured again. Drawn with a
 * zoom already set and no stored width (never measured), the image uses the
 * width written in its source, else its own.
 *
 * An image too small for the zoom buttons at 100 % (`zoomBarFits`, from its
 * source and its own size, nothing measured) is marked `image-embed-tight`
 * and shows its Inspect button alone, at every zoom. One that has the buttons
 * keeps them zoomed out, where its host keeps the room the bar needs
 * (`zoomBarRoom`), so they stay whole and clickable. Both follow the note's
 * font where the image is drawn, since the bar is sized in em.
 */
interface ImageSurfaceParts {
  host: HTMLElement;
  image: HTMLImageElement;
  container: HTMLElement;
  authorWidth: number | undefined;
  store: ZoomStore;
  key: string;
}

function imageSurface(parts: ImageSurfaceParts): ZoomSurface {
  const { host, image, authorWidth } = parts;
  const bar = barChrome(host, image, authorWidth);
  let base: number | undefined;
  let isDrawn = false;
  let restoreReserve: (() => void) | undefined;
  return {
    element: image,
    scroller: host,
    apply(percent, fromUser) {
      if (isUnzoomed(percent)) {
        if (isDrawn) {
          host.style.width = "";
          host.style.minWidth = "";
          host.style.minHeight = "";
          image.style.width = "";
          image.style.maxWidth = "";
          image.style.height = "";
          image.removeAttribute(ZOOMED_IMAGE);
          restoreReserve?.();
          restoreReserve = undefined;
          isDrawn = false;
        }
        base = undefined;
        bar.markTight();
        return;
      }
      base ??= unzoomedWidth(parts, fromUser);
      if (base === undefined) {
        return;
      }
      const style = imageZoomStyle(base, percent);
      if (!isDrawn) {
        restoreReserve = releaseInlineReserve(parts.container);
      }
      host.style.width = style.host;
      image.style.width = style.image;
      image.style.maxWidth = "none";
      image.style.height = "auto";
      image.setAttribute(ZOOMED_IMAGE, "");
      isDrawn = true;
      bar.markTight();
      bar.keepRoom(base, percent);
    },
    // An image already shrinks to the column, so it never needs more than 100 %.
    fit: () => ZOOM_DEFAULT,
  };
}

function unzoomedWidth(
  {
    image,
    authorWidth,
    store,
    key,
  }: Pick<ImageSurfaceParts, "image" | "authorWidth" | "store" | "key">,
  fromUser: boolean,
) {
  // Only an interaction may measure the unzoomed image. On remount use the
  // key's saved measurement or its authored/intrinsic width.
  const shown = fromUser ? image.getBoundingClientRect().width : 0;
  const base =
    (fromUser ? undefined : store.baseOf(key)) ??
    imageBaseWidth({ shown, authorWidth, naturalWidth: image.naturalWidth });
  if (base !== undefined && shown > 0) {
    store.setBase(key, base);
  }
  return base;
}

/** A |WxH inline widget reserves its written height while unresolved. Once
 * zoomed, it must follow the drawing, not hold the next line at that floor.
 * The pass (not an ancestor search) owns the reserve: an image inside an
 * embedded note must never change the outer note widget's styles. */
function releaseInlineReserve(
  container: HTMLElement,
): (() => void) | undefined {
  const height = container.style.minHeight;
  if (!height || !container.classList.contains("md-inline-render")) {
    return undefined;
  }
  container.style.minHeight = "";
  return () => {
    container.style.minHeight = height;
  };
}

/**
 * What the zoom does to the bar's room in the host: `markTight` for an image
 * too small for the buttons at 100 %, and `keepRoom` when the drawing at
 * the current zoom is too small to hold those buttons.
 */
function barChrome(
  host: HTMLElement,
  image: HTMLImageElement,
  authorWidth: number | undefined,
) {
  const ratio = (): number =>
    image.naturalWidth > 0 ? image.naturalHeight / image.naturalWidth : 0;
  const compactAtMount = host.classList.contains("image-embed-compact");
  // Read each time the bar is sized: on a reader's interaction or zoom, or
  // for an image drawn already zoomed; never for one drawn at 100 %. Not kept,
  // so a font changed since is the one used (an image nobody zooms keeps the
  // bar it was given until it is drawn again).
  const fontSize = (): number =>
    parseFloat(
      host.ownerDocument.defaultView?.getComputedStyle(host).fontSize ?? "",
    );
  return {
    markTight(): void {
      const width = authorWidth ?? image.naturalWidth;
      const written = Number(image.getAttribute("height"));
      const height = written > 0 ? written : width * ratio();
      host.classList.toggle(
        "image-embed-tight",
        compactAtMount || !zoomBarFits(width, height, fontSize()),
      );
    },
    keepRoom(base: number, percent: number): void {
      const width = (base * percent) / 100;
      const font = fontSize();
      const isTooSmall =
        !host.classList.contains("image-embed-tight") &&
        !zoomBarFits(width, width * ratio(), font);
      const room = zoomBarRoom(font);
      host.style.minWidth = isTooSmall ? `${room.width}px` : "";
      host.style.minHeight = isTooSmall ? `${room.height}px` : "";
    },
  };
}
