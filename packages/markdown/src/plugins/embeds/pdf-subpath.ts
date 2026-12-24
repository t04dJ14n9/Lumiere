/**
 * What a PDF embed's `#…` says, in Obsidian's and PDF++'s parameters and
 * VSCodian PDF's `viewrect`. No DOM: the height estimate reads it too.
 */

type FourNumbers = readonly [number, number, number, number];

/**
 * A box of a page, shown as a picture. `rect` is PDF++'s: two corners in the
 * PDF's own coordinates (y up). `viewRect` is VSCodian's: left, top, width
 * and height from the top left of the page. Neither turns with the page.
 */
export interface PdfBox {
  readonly kind: "rect" | "viewRect";
  readonly numbers: FourNumbers;
}

export interface PdfEmbedParams {
  readonly page: number;
  readonly height?: number;
  /** PDF++'s `width=`, for a box. */
  readonly width?: number;
  readonly box?: PdfBox;
}

function fragmentOf(target: string): string {
  const clean = target.split("|")[0] ?? "";
  const hash = clean.indexOf("#");
  return hash < 0 ? "" : clean.slice(hash + 1).trim();
}

function positive(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function boxOf(params: URLSearchParams): PdfBox | undefined {
  for (const [key, kind] of [
    ["rect", "rect"],
    ["viewrect", "viewRect"],
  ] as const) {
    const parts = params.get(key)?.split(",") ?? [];
    const numbers = parts.map((part) => Number.parseFloat(part));
    if (numbers.length !== 4 || !numbers.every(Number.isFinite)) {
      continue;
    }
    const [a, b, c, d] = numbers as [number, number, number, number];
    const hasArea = kind === "rect" ? a !== c && b !== d : c > 0 && d > 0;
    if (hasArea) {
      return { kind, numbers: [a, b, c, d] };
    }
  }
  return undefined;
}

/**
 * Parse an embed target's PDF parameters (`#page=3`, `#height=400`,
 * `#page=3&rect=…&width=300`).
 */
export function parsePdfEmbedSubpath(
  target: string,
  fallbackHeight?: number,
): PdfEmbedParams {
  const params = new URLSearchParams(fragmentOf(target));
  const rawPage = Number.parseInt(params.get("page") ?? "", 10);
  const hasPage = Number.isFinite(rawPage) && rawPage >= 1;
  const fallback = positive(fallbackHeight);
  const height =
    positive(Number.parseInt(params.get("height") ?? "", 10)) ??
    (fallback === undefined ? undefined : Math.round(fallback));
  const width = positive(Number.parseFloat(params.get("width") ?? ""));
  // As PDF++: a box is one only of a page the link names.
  const box = hasPage ? boxOf(params) : undefined;
  return {
    page: hasPage ? rawPage : 1,
    ...(height === undefined ? {} : { height }),
    ...(width === undefined ? {} : { width }),
    ...(box ? { box } : {}),
  };
}

/** The path a target names, without its `#…` and `|size`. */
function pathOf(target: string): string {
  return (target.split("|")[0] ?? "").split("#")[0]?.trim() ?? "";
}

/**
 * What the embed's Open PDF opens: the whole place the link names (passage,
 * selection, box) while the embed shows its page, else the page shown.
 */
export function formatPdfOpenTarget(target: string, page: number): string {
  const shown = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const linked = parsePdfEmbedSubpath(target).page;
  // The embed's own size says nothing about the place.
  const place =
    shown === linked
      ? fragmentOf(target)
          .split("&")
          .filter((part) => part && !/^(?:page|height|width)=/u.test(part))
      : [];
  const written = /(?:^|&)(page=[^&#]*)/u.exec(fragmentOf(target))?.[1];
  const pageParameter = shown === linked && written ? written : `page=${shown}`;
  return `${pathOf(target)}#${[pageParameter, ...place].join("&")}`;
}

/** Extract the display filename for the PDF embed toolbar. */
export function pdfFilename(target: string): string {
  const basePath = pathOf(target);
  const rawName = basePath.split("/").at(-1) || basePath;
  try {
    return decodeURIComponent(rawName);
  } catch {
    return rawName;
  }
}

/** A box's height over its width, as written: the page's turn swaps them. */
export function boxRatio({ kind, numbers }: PdfBox): number {
  const [a, b, c, d] = numbers;
  return kind === "rect" ? Math.abs((d - b) / (c - a)) : d / c;
}

/** What a page's layout says about where its boxes are. */
export interface BoxLayout {
  readonly pdfCropBox: {
    readonly left: number;
    readonly bottom: number;
    readonly right: number;
    readonly top: number;
  };
  /** The visible page, unturned. */
  readonly size: { readonly width: number; readonly height: number };
}

/**
 * The box in the engine's page space (from the visible page's top left, y
 * down, unturned), clipped to the page; undefined when nothing of it is on it.
 */
export function boxArea(
  { kind, numbers }: PdfBox,
  { pdfCropBox, size }: BoxLayout,
): { x: number; y: number; width: number; height: number } | undefined {
  const [a, b, c, d] = numbers;
  const [left, top, right, bottom] =
    kind === "viewRect"
      ? [a, b, a + c, b + d]
      : [
          Math.min(a, c) - pdfCropBox.left,
          pdfCropBox.top - Math.max(b, d),
          Math.max(a, c) - pdfCropBox.left,
          pdfCropBox.top - Math.min(b, d),
        ];
  const x = Math.max(0, left);
  const y = Math.max(0, top);
  const width = Math.min(size.width, right) - x;
  const height = Math.min(size.height, bottom) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}
