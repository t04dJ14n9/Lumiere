import { isUnzoomed } from "../../shared/zoom";
import { ZoomStore } from "../../shared/zoom-store";
import { ZoomWheel } from "../../webview/ui/zoom-wheel";
import type { RenderPass } from "../render/api";
import type { EmbedLives } from "./embed-lives";
import { imageZoomKey } from "./image-zoom-key";
import { bindImageZoom, type ImageZooms } from "./image-zoom";
import type { PassEmbeds } from "./post-process";

/** The passes already tracked for resource reloads also own nested images.
 * Walk up to the nearest pass only when its actions are requested. */
export class EmbedPasses extends Map<HTMLElement, PassEmbeds> {
  zooms?: ImageZooms;

  prepare(
    host: HTMLElement,
    root: HTMLElement,
    cleanups: Set<() => void>,
  ): void {
    for (let node: HTMLElement | null = host; node; node = node.parentElement) {
      const embeds = this.get(node);
      if (embeds) {
        if (!this.zooms) {
          this.zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
          cleanups.add(this.zooms.wheel.listen(root));
        }
        embeds.prepareImage(host, this.zooms);
        return;
      }
    }
  }
}

export function prepareImageActions(
  host: HTMLElement,
  zooms: ImageZooms,
  owner: { pass: RenderPass; lives: EmbedLives<HTMLElement> },
  restore: boolean,
): void {
  const actions = host.querySelector<HTMLElement>(":scope > .embed-actions");
  const image = host.querySelector<HTMLImageElement>(":scope > img");
  if (!actions || !image || actions.querySelector(".mw-zoom")) {
    return;
  }
  const key = imageZoomKey(image);
  if (restore && isUnzoomed(zooms.store.zoomOf(key))) {
    return;
  }
  const node = image.hasAttribute("data-resource") ? image : host;
  bindImageZoom({
    zooms,
    key,
    pass: owner.pass,
    host,
    image,
    actions,
    signal: owner.lives.signal(node),
  });
}
