/**
 * The zoom of a Mermaid diagram or an image in a note, as a percentage of the
 * size it shows at 100 %. It is a view of the note, never written to the file.
 */

export const ZOOM_MIN = 25;
export const ZOOM_MAX = 400;
/** The size the note draws without any zoom. */
export const ZOOM_DEFAULT = 100;

/** What `+` and `-` step through, from the current zoom. */
export const ZOOM_STEPS: readonly number[] = [
  25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400,
];

/** Zooms closer than this are the same: a wheel can land a hair off a step. */
const TOLERANCE = 0.01;

export function clampZoom(percent: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, percent));
}

/** The zoom a diagram starts at, from its setting: a bad value is the default. */
export function zoomSetting(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? clampZoom(value)
    : ZOOM_DEFAULT;
}

/** Whether a zoom draws the size the note draws anyway (nothing to change). */
export function isUnzoomed(percent: number): boolean {
  return Math.abs(percent - ZOOM_DEFAULT) < TOLERANCE;
}

/** The next step above (`1`) or below (`-1`) `current`, held at the ends. */
export function stepZoom(current: number, direction: 1 | -1): number {
  if (direction === 1) {
    return ZOOM_STEPS.find((step) => step > current + TOLERANCE) ?? ZOOM_MAX;
  }
  return (
    ZOOM_STEPS.filter((step) => step < current - TOLERANCE).at(-1) ?? ZOOM_MIN
  );
}

/** A wheel's zoom: continuous, to two decimals, held between the ends. */
export function zoomByFactor(current: number, factor: number): number {
  return Math.round(clampZoom(current * factor) * 100) / 100;
}

/**
 * The zoom that fits something `baseWidth` wide, at 100 %, into a column
 * `columnWidth` wide: smaller than 100 % only when it is wider than the
 * column, and never below the smallest zoom. Without a width, 100 %.
 */
export function fitZoom(
  baseWidth: number | undefined,
  columnWidth: number,
): number {
  if (baseWidth === undefined || columnWidth <= 0 || baseWidth <= columnWidth) {
    return ZOOM_DEFAULT;
  }
  // Rounded down, so the fitted size never spills past the column.
  return clampZoom(Math.floor((columnWidth / baseWidth) * 10_000) / 100);
}

export function formatZoom(percent: number): string {
  return `${Math.round(percent)}%`;
}
