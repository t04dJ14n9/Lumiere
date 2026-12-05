/**
 * The widths a zoom draws, as CSS. A zoomed diagram or image changes its
 * layout width (its height follows), so the text below it reflows and the
 * block grows with it; a transform would leave the space it had. Every size
 * comes from the element's own attributes, never from measuring the layout.
 */

/** A width at 100 %: as CSS, and in pixels when it is a fixed number. */
export interface BaseWidth {
  css: string;
  px: number | undefined;
}

/** What an SVG says about its size. */
export interface SvgSize {
  /** The `width` attribute. */
  width: string | null;
  /** The inline `max-width` Mermaid sets with `width="100%"`. */
  maxWidth: string;
  /** The `viewBox` attribute. */
  viewBox: string | null;
}

const FIXED_WIDTH = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/u;
const PERCENT_WIDTH = /^\s*(\d+(?:\.\d+)?)%\s*$/u;
const PIXEL_WIDTH = /^\s*(\d+(?:\.\d+)?)px\s*$/u;

/** The width of a `viewBox`, if it has one. */
export function viewBoxWidth(viewBox: string | null): number | undefined {
  const parts = viewBox
    ?.trim()
    .split(/[\s,]+/u)
    .map(Number);
  const width = parts?.length === 4 ? parts[2] : undefined;
  return width !== undefined && Number.isFinite(width) && width > 0
    ? width
    : undefined;
}

/**
 * The width a Mermaid SVG shows at 100 %: its `width` in pixels (flowcharts,
 * sequence diagrams); or, for the types that fill the column up to their
 * `max-width` (`width="100%"`: Gantt, journey, class, state, pie), that
 * share of the column, up to the max-width; or its `viewBox`.
 */
export function svgBaseWidth(size: SvgSize): BaseWidth | undefined {
  const fixed = FIXED_WIDTH.exec(size.width ?? "")?.[1];
  if (fixed !== undefined) {
    return { css: `${Number(fixed)}px`, px: Number(fixed) };
  }
  const percent = PERCENT_WIDTH.exec(size.width ?? "")?.[1];
  if (percent !== undefined) {
    const max = PIXEL_WIDTH.exec(size.maxWidth)?.[1];
    return {
      css:
        max === undefined
          ? `${Number(percent)}%`
          : `min(${Number(percent)}%, ${Number(max)}px)`,
      px: undefined,
    };
  }
  const native = viewBoxWidth(size.viewBox);
  return native === undefined ? undefined : { css: `${native}px`, px: native };
}

const round = (value: number, places: number): number =>
  Math.round(value * 10 ** places) / 10 ** places;

/** `base` at a zoom, as a CSS width. */
export function zoomedWidth(base: BaseWidth, percent: number): string {
  if (base.px !== undefined) {
    return `${round((base.px * percent) / 100, 2)}px`;
  }
  return `calc(${base.css} * ${round(percent / 100, 4)})`;
}

/**
 * The width an image shows at 100 %: what it is drawn at when the reader
 * first zooms it (`shown`, measured), whatever sets it. Before that is
 * known (the image is not laid out, or has not loaded) the width written in
 * its source (`![[a.png|300]]`, `![alt|300](a.png)`), else its own. The
 * column's width caps what it shows, and the styles below keep that cap in
 * the zoom.
 */
export function imageBaseWidth(size: {
  shown: number;
  authorWidth: number | undefined;
  naturalWidth: number;
}): number | undefined {
  const width =
    size.shown > 0 ? size.shown : (size.authorWidth ?? size.naturalWidth);
  return width > 0 ? width : undefined;
}

/**
 * How a zoomed image is drawn. At 100 % it shows `min(base, column)`, the
 * written or own width shrunk to the line, so a zoom multiplies that: the
 * host (the box the buttons and the scroll belong to) follows the column.
 * The image itself cannot exceed its scaled pixel width, even when the host
 * keeps extra room for a toolbar. Zooming in allows the image to overflow
 * the scrollable host by the same factor when the column narrows. Its
 * height follows, so a width and height written in the source (`|300x200`)
 * give way to the image's own proportions.
 */
export function imageZoomStyle(
  base: number,
  percent: number,
): { host: string; image: string } {
  const shown = `calc(min(${base}px, 100%) * ${round(percent / 100, 4)})`;
  const pixels = round((base * percent) / 100, 2);
  return { host: shown, image: `min(${pixels}px, ${Math.max(100, percent)}%)` };
}

/**
 * The smallest image that holds the zoom buttons at a 16 px note font: their
 * bar wraps in three rows of 72 px inside it.
 */
const BAR_MIN_WIDTH = 100;
const BAR_MIN_HEIGHT = 80;
/** The room under and around the bar: the host's 7 px under the image and the bar's 8 px margin. */
const BAR_ROOM_HEIGHT = 88;
/** The note font the sizes above were measured at. */
const BAR_FONT_SIZE = 16;

/**
 * How much larger the bar is at `fontSize` px: its text and buttons are sized
 * in em, so it grows with the note's font (at 40 px, Reset alone is 108 px
 * wide). A smaller font keeps the 16 px sizes, since the padding is in px.
 */
function barScale(fontSize: number): number {
  return fontSize > BAR_FONT_SIZE ? fontSize / BAR_FONT_SIZE : 1;
}

/** The room, in px, the host of an image needs for that bar at `fontSize`. */
export function zoomBarRoom(fontSize: number = BAR_FONT_SIZE): {
  width: number;
  height: number;
} {
  const scale = barScale(fontSize);
  return { width: BAR_MIN_WIDTH * scale, height: BAR_ROOM_HEIGHT * scale };
}

/**
 * Whether an image shown `width` by `height` px (0: not known yet) has room
 * for the zoom buttons, at a note font of `fontSize` px. It is asked of the
 * size at 100 %: an image that is too small then shows its Inspect button
 * alone at every zoom, and one that has the buttons keeps them (see
 * `zoomBarRoom`).
 */
export function zoomBarFits(
  width: number,
  height: number,
  fontSize: number = BAR_FONT_SIZE,
): boolean {
  const scale = barScale(fontSize);
  return (
    !(width > 0 && width < BAR_MIN_WIDTH * scale) &&
    !(height > 0 && height < BAR_MIN_HEIGHT * scale)
  );
}

/**
 * The scroll offset that keeps the point under the pointer where it was
 * while the width changes: `pointerX` is its distance from the element's
 * left edge before the change.
 */
export function anchoredScrollLeft(input: {
  scrollLeft: number;
  pointerX: number;
  before: number;
  after: number;
}): number {
  const { scrollLeft, pointerX, before, after } = input;
  if (before <= 0 || after <= 0) {
    return scrollLeft;
  }
  return scrollLeft + (pointerX * after) / before - pointerX;
}
