import type { ViewSize } from "./api";

/** Whether the view got wider or taller: a part closed, and its room went to the view. */
export function grew(before: ViewSize, after: ViewSize): boolean {
  return after.width > before.width || after.height > before.height;
}

/** What measuring a closed part says about it. */
export type MeasuredPart = "open" | "closed" | "unknown";

/**
 * Whether a part was open before it was closed, from the view's size before
 * and after. VS Code does not tell an extension, so it is read from the view:
 * a part that was open gives its room to it. A missing size is a measurement
 * that could not be made.
 */
export function measuredPart(
  before: ViewSize | undefined,
  after: ViewSize | undefined,
): MeasuredPart {
  if (!before || !after) {
    return "unknown";
  }
  return grew(before, after) ? "open" : "closed";
}
