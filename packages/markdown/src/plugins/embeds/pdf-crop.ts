/**
 * A box of a PDF page as a picture (`![[paper.pdf#page=3&rect=…]]`), as
 * PDF++ shows it: as wide as written, or as the note's line, drawn again when
 * it gets wider so it stays sharp. Double-click or Open PDF opens the PDF at
 * the box; a click does nothing, as on an image.
 */
import { t } from "@workshop/l10n";
import {
  forgetPdfDocument,
  screenPixelRatio,
  sharedPdfDocument,
  type OpenedPdf,
  type RenderedPdfPage,
} from "./pdf-documents";
import { openPdfInEngine } from "./pdf-engine";
import { formatPdfOpenTarget, pdfFilename, type PdfBox } from "./pdf-subpath";
import type { MountPdfEmbedOptions } from "./pdf-embed";

export interface MountPdfCropOptions extends MountPdfEmbedOptions {
  readonly page: number;
  readonly box: PdfBox;
  /** CSS pixels; without it, the note's width. */
  readonly width?: number | undefined;
  /** What the picture is, for a screen reader: a Markdown image's text. */
  readonly label?: string | undefined;
}

/** A picture this much wider than it was drawn for is drawn again. */
const REDRAW_GROWTH = 1.15;

function buildCropDom(options: MountPdfCropOptions) {
  const { target, page, width, label, signal, open, wiki } = options;
  const container = document.createElement("div");
  container.className = "pdf-crop";
  if (width !== undefined) {
    container.style.width = `${width}px`;
    // A written width may be narrower than the cell's floor in the CSS.
    container.style.minWidth = "0";
  }
  const canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    label || t("{0}, page {1}", pdfFilename(target), page),
  );
  const openBtn = document.createElement("button");
  openBtn.type = "button";
  openBtn.className = "open-embed pdf-open-button";
  openBtn.textContent = t("Open PDF ↗");
  const place = formatPdfOpenTarget(target, page);
  openBtn.setAttribute("aria-label", t("Open {0}", place));
  const openPlace = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    open(place, wiki);
  };
  openBtn.addEventListener("click", openPlace, { signal });
  canvas.addEventListener("dblclick", openPlace, { signal });
  container.append(canvas, openBtn);
  return { container, canvas };
}

function paint(canvas: HTMLCanvasElement, picture: RenderedPdfPage): void {
  canvas.width = picture.width;
  canvas.height = picture.height;
  const rgba = new Uint8ClampedArray(picture.rgba);
  canvas
    .getContext("2d")
    ?.putImageData(new ImageData(rgba, picture.width, picture.height), 0, 0);
}

/** Draws the box at the width it has, and again only when that grows. */
function cropPainter(
  options: MountPdfCropOptions,
  { container, canvas }: ReturnType<typeof buildCropDom>,
): (width: number) => Promise<void> {
  const { target, url, page, box, signal, measure } = options;
  let drawn = 0;
  let opened: Promise<OpenedPdf> | undefined;
  return async (width) => {
    if (width <= drawn * REDRAW_GROWTH) {
      return;
    }
    drawn = width;
    try {
      opened ??= sharedPdfDocument(url, signal, { open: openPdfInEngine });
      const picture = await (
        await opened
      ).render(page, width, screenPixelRatio(), box);
      // A wider one may have been asked for while this one was drawn.
      if (!signal.aborted && drawn === width) {
        paint(canvas, picture);
        container.classList.add("pdf-crop-drawn");
        measure();
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      void opened?.then(
        (document) => forgetPdfDocument(url, document),
        () => undefined,
      );
      container.classList.add("pdf-embed-error");
      container.textContent = t(
        "Could not render {0}: {1}",
        pdfFilename(target),
        String(error),
      );
      measure();
    }
  };
}

export function mountPdfCrop(options: MountPdfCropOptions): void {
  const dom = buildCropDom(options);
  options.node.replaceChildren(dom.container);
  const draw = cropPainter(options, dom);
  // Reports at once, and again whenever the note's width changes.
  const widths = new ResizeObserver(([entry]) => {
    const width = Math.round(entry?.contentRect.width ?? 0);
    if (width > 0) {
      void draw(width);
    }
  });
  widths.observe(dom.container);
  options.signal.addEventListener("abort", () => widths.disconnect(), {
    once: true,
  });
}
