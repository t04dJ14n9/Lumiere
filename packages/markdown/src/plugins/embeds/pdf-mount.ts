/** A PDF embed: a box of a page when its link names one, else the page. */
import { mountPdfCrop } from "./pdf-crop";
import { mountPdfEmbed, type MountPdfEmbedOptions } from "./pdf-embed";
import { parsePdfEmbedSubpath } from "./pdf-subpath";

export function mountPdf({
  written,
  ...options
}: MountPdfEmbedOptions & {
  /** The element the note's size is written on: `node`, or the image it stands in for. */
  readonly written: HTMLElement;
}): void {
  // `![[a.pdf|300]]` carries data attributes, `![alt|300](a.pdf)` an image's.
  const size = (name: "width" | "height"): number | undefined =>
    Number(written.dataset[name] ?? written.getAttribute(name)) || undefined;
  const { page, box, width } = parsePdfEmbedSubpath(options.target);
  if (box) {
    mountPdfCrop({
      ...options,
      page,
      box,
      width: width ?? size("width"),
      label: written.getAttribute("alt") ?? written.dataset["alt"],
    });
  } else {
    mountPdfEmbed({ ...options, height: size("height") });
  }
}
