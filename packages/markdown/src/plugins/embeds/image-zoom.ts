import type { RenderPass } from "../render/api";
import { ZOOM_DEFAULT, isUnzoomed } from "../../shared/zoom";
import type { ZoomStore } from "../../shared/zoom-store";
import {
  imageBaseWidth,
  imageZoomStyle,
  zoomBarFits,
} from "../../shared/zoom-width";
import { bindZoom, type ZoomSurface } from "../../webview/ui/zoom-binding";
import { createZoomControls } from "../../webview/ui/zoom-controls";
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
  /** The image's file: identical images share a zoom. */
  key: string;
  signal: AbortSignal;
}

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
  const surface = imageSurface({ host, image, authorWidth });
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
        surface.apply(zooms.store.zoomOf(key), false);
        pass.measure();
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
 * (the only layout read, and none while the note is drawn), kept while the
 * image stays zoomed, and forgotten on return to 100 %, so a later resize or
 * edited size is measured again.
 *
 * An image too small for the zoom buttons (`zoomBarFits`, by the size it
 * shows at this zoom, from its source and its own size, nothing measured)
 * is marked `image-embed-tight`, and shows its Inspect button alone.
 */
function imageSurface(parts: {
  host: HTMLElement;
  image: HTMLImageElement;
  authorWidth: number | undefined;
}): ZoomSurface {
  const { host, image, authorWidth } = parts;
  let base: number | undefined;
  const markTight = (percent: number): void => {
    const width =
      base === undefined
        ? (authorWidth ?? image.naturalWidth)
        : (base * percent) / 100;
    const ratio =
      image.naturalWidth > 0 ? image.naturalHeight / image.naturalWidth : 0;
    const written = Number(image.getAttribute("height"));
    const height = base === undefined && written > 0 ? written : width * ratio;
    host.classList.toggle("image-embed-tight", !zoomBarFits(width, height));
  };
  return {
    element: image,
    scroller: host,
    apply(percent, fromUser) {
      if (isUnzoomed(percent)) {
        if (base !== undefined) {
          host.style.width = "";
          image.style.width = "";
          image.style.maxWidth = "";
          image.style.height = "";
          base = undefined;
        }
        markTight(percent);
        return;
      }
      base ??= imageBaseWidth({
        shown: fromUser ? image.getBoundingClientRect().width : 0,
        authorWidth,
        naturalWidth: image.naturalWidth,
      });
      if (base === undefined) {
        return;
      }
      const style = imageZoomStyle(base, percent);
      host.style.width = style.host;
      image.style.width = style.image;
      image.style.maxWidth = "none";
      image.style.height = "auto";
      markTight(percent);
    },
    // An image already shrinks to the column, so it never needs more than 100 %.
    fit: () => ZOOM_DEFAULT,
  };
}
