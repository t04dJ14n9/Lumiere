import type { RenderPass } from "../render/api";
import { ZOOM_DEFAULT, isUnzoomed } from "../../shared/zoom";
import type { ZoomStore } from "../../shared/zoom-store";
import { imageBaseWidth, imageZoomStyle } from "../../shared/zoom-width";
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
  /** The embed's placeholder, which carries the width written in the source (`|300`). */
  node: HTMLElement;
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

function writtenWidth(node: HTMLElement): number | undefined {
  return node.dataset.width ? Number(node.dataset.width) : undefined;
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
  const authorWidth = writtenWidth(options.node);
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
  signal.addEventListener("abort", () => surface.apply(ZOOM_DEFAULT), {
    once: true,
  });
  if (authorWidth === undefined && !image.complete) {
    // Its own width is known once it loads; until then there is nothing to scale.
    image.addEventListener(
      "load",
      () => {
        surface.apply(zooms.store.zoomOf(key));
        pass.measure();
      },
      { once: true, signal },
    );
  }
}

/**
 * The host's width and the image's are set, and the image's cap lifted, only
 * while the zoom is not 100 %. At 100 % the styles are not there at all.
 */
function imageSurface(parts: {
  host: HTMLElement;
  image: HTMLImageElement;
  authorWidth: number | undefined;
}): ZoomSurface {
  const { host, image, authorWidth } = parts;
  let isDrawn = false;
  return {
    element: image,
    scroller: host,
    apply(percent) {
      if (isUnzoomed(percent)) {
        if (isDrawn) {
          host.style.width = "";
          image.style.width = "";
          image.style.maxWidth = "";
          image.style.height = "";
          isDrawn = false;
        }
        return;
      }
      const base = imageBaseWidth({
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
      isDrawn = true;
    },
    // An image already shrinks to the column, so it never needs more than 100 %.
    fit: () => ZOOM_DEFAULT,
  };
}
