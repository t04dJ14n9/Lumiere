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
  /** The keys whose other drawings follow a zoom, watched from the first one set up, and how to stop. */
  private readonly followed = new Map<string, () => void>();

  prepare(
    host: HTMLElement,
    root: HTMLElement,
    cleanups: Set<() => void>,
  ): void {
    const embeds = this.ownerOf(host);
    if (!embeds) {
      return;
    }
    if (!this.zooms) {
      this.zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
      const stopWheel = this.zooms.wheel.listen(root);
      cleanups.add(() => {
        stopWheel();
        for (const stop of this.followed.values()) {
          stop();
        }
        this.followed.clear();
      });
    }
    embeds.prepareImage(host, this.zooms);
    this.follow(host, this.zooms);
  }

  /** The pass that drew `host`: the nearest one around it. */
  private ownerOf(host: HTMLElement): PassEmbeds | undefined {
    for (let node: HTMLElement | null = host; node; node = node.parentElement) {
      const embeds = this.get(node);
      if (embeds) {
        return embeds;
      }
    }
    return undefined;
  }

  /**
   * Only an image the reader reached has its buttons and listens to its
   * key. When that key leaves 100 %, the other drawings of the same file and
   * size, in any pass, are set up too, so every one of them shows the zoom.
   * Nothing is watched or searched for a key nobody zoomed.
   */
  private follow(host: HTMLElement, zooms: ImageZooms): void {
    const image = host.querySelector<HTMLImageElement>(":scope > img");
    const key = image && imageZoomKey(image);
    if (!key || this.followed.has(key)) {
      return;
    }
    // Only when it leaves 100 %: from then on every drawing of the key is
    // set up and follows it, and one drawn later is drawn zoomed.
    let wasZoomed = !isUnzoomed(zooms.store.zoomOf(key));
    const stop = zooms.store.subscribe(key, (percent) => {
      const isZoomed = !isUnzoomed(percent);
      if (isZoomed && !wasZoomed) {
        this.setUpDrawingsOf(key, zooms);
      }
      wasZoomed = isZoomed;
    });
    this.followed.set(key, stop);
  }

  private setUpDrawingsOf(key: string, zooms: ImageZooms): void {
    const hosts = new Set<HTMLElement>();
    for (const container of this.keys()) {
      for (const image of container.querySelectorAll<HTMLImageElement>(
        ".image-embed > img",
      )) {
        if (imageZoomKey(image) === key && image.parentElement) {
          hosts.add(image.parentElement);
        }
      }
    }
    for (const host of hosts) {
      this.ownerOf(host)?.prepareImage(host, zooms, true);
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
