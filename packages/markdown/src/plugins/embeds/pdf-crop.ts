/**
 * A box of a PDF page as a picture (`![[paper.pdf#page=3&rect=…]]`), as
 * PDF++ shows it: as wide as written, or as the note's line, drawn again when
 * it needs more pixels (wider, or zoomed) so it stays sharp. Double-click or Open PDF opens the PDF at
 * the box; a click does nothing, as on an image.
 */
import { t } from "@workshop/l10n";
import {
  forgetPdfDocument,
  OutsidePageError,
  screenPixelRatio,
  sharedPdfDocument,
  type OpenedPdf,
  type RenderedPdfPage,
} from "./pdf-documents";
import { openPdfInEngine } from "./pdf-engine";
import {
  boxRatio,
  formatPdfOpenTarget,
  pdfFilename,
  type PdfBox,
} from "./pdf-subpath";
import type { MountPdfEmbedOptions } from "./pdf-embed";

export interface MountPdfCropOptions extends MountPdfEmbedOptions {
  readonly page: number;
  readonly box: PdfBox;
  /** CSS pixels; without it, the note's width. */
  readonly width?: number | undefined;
  /** What the picture is, for a screen reader: a Markdown image's text. */
  readonly label?: string | undefined;
}

/** A picture that needs this many times the pixels across is drawn again. */
const REDRAW_GROWTH = 1.15;

/** Under this size, in CSS pixels, the button goes below the picture. */
const SMALL_WIDTH = 120;
const SMALL_HEIGHT = 60;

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
  // The box's shape before it is drawn, so the note below does not move.
  canvas.width = 1000;
  canvas.height = Math.min(4000, Math.round(1000 * boxRatio(options.box)));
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
  return { container, canvas, openBtn, openPlace };
}

function paint(canvas: HTMLCanvasElement, picture: RenderedPdfPage): void {
  canvas.width = picture.width;
  canvas.height = picture.height;
  const rgba = new Uint8ClampedArray(picture.rgba);
  canvas
    .getContext("2d")
    ?.putImageData(new ImageData(rgba, picture.width, picture.height), 0, 0);
}

/** The link's box is off the page: say so, and keep the way to the PDF. */
function showOutside(
  { container, canvas, openPlace }: ReturnType<typeof buildCropDom>,
  message: string,
  signal: AbortSignal,
): void {
  const text = document.createElement("div");
  text.textContent = message;
  text.addEventListener("dblclick", openPlace, { signal });
  container.classList.add("pdf-embed-error");
  canvas.replaceWith(text);
}

/** Draws the box for the width it has, and again only for more pixels. */
function cropPainter(
  options: MountPdfCropOptions,
  dom: ReturnType<typeof buildCropDom>,
): (width: number) => Promise<void> {
  const { container, canvas } = dom;
  const { target, url, page, box, signal, measure } = options;
  let drawn = 0;
  let opened: Promise<OpenedPdf> | undefined;
  return async (width) => {
    const pixels = width * screenPixelRatio();
    if (pixels <= drawn * REDRAW_GROWTH) {
      return;
    }
    drawn = pixels;
    try {
      opened ??= sharedPdfDocument(url, signal, { open: openPdfInEngine });
      const picture = await (
        await opened
      ).render(page, width, screenPixelRatio(), box);
      // A wider one may have been asked for while this one was drawn.
      if (!signal.aborted && drawn === pixels) {
        paint(canvas, picture);
        container.classList.add("pdf-crop-drawn");
        measure();
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      if (error instanceof OutsidePageError) {
        showOutside(dom, error.message, signal);
        measure();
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

/** Calls `changed` when a zoom or another screen changes the pixel ratio. */
function onPixelRatioChange(signal: AbortSignal, changed: () => void): void {
  globalThis
    .matchMedia(`(resolution: ${globalThis.devicePixelRatio}dppx)`)
    .addEventListener(
      "change",
      () => {
        changed();
        onPixelRatioChange(signal, changed);
      },
      { once: true, signal },
    );
}

export function mountPdfCrop(options: MountPdfCropOptions): void {
  const dom = buildCropDom(options);
  options.node.replaceChildren(dom.container);
  const draw = cropPainter(options, dom);
  let shown = 0;
  // Reports at once, and again whenever the picture's size changes.
  const sizes = new ResizeObserver(([entry]) => {
    const { width = 0, height = 0 } = entry?.contentRect ?? {};
    shown = Math.round(width);
    if (shown > 0) {
      dom.container.classList.toggle(
        "pdf-crop-small",
        width < SMALL_WIDTH || height < SMALL_HEIGHT,
      );
      void draw(shown);
    }
  });
  sizes.observe(dom.canvas);
  onPixelRatioChange(options.signal, () => void draw(shown));
  options.signal.addEventListener("abort", () => sizes.disconnect(), {
    once: true,
  });
}
