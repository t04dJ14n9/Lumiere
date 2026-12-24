/** Where the card of a highlight goes in the window (`backlink-card.tsx`). */

const CARD_HEIGHT = 320;
export const CARD_WIDTH = 420;
/** Less room than this beside the highlight, and the card covers part of it. */
const MIN_HEIGHT = 120;
const GAP = 4;
const EDGE = 8;

export interface CardPlace {
  left: number;
  /** One of the two is set: from the window's top, or its bottom. */
  top?: number;
  bottom?: number;
  maxHeight: number;
}

/**
 * Under the whole highlight, or over it where there is more room; over its
 * lines, at the window's bottom, when it reaches past both.
 */
export function placeCard(
  lines: readonly { left: number; top: number; bottom: number }[],
  view: { width: number; height: number },
): CardPlace {
  const top = Math.min(...lines.map((line) => line.top));
  const bottom = Math.max(...lines.map((line) => line.bottom));
  const rightmost = view.width - CARD_WIDTH - EDGE;
  const left = Math.max(
    EDGE,
    Math.min(rightmost, ...lines.map((line) => line.left)),
  );
  const below = view.height - bottom - GAP - EDGE;
  const above = top - GAP - EDGE;
  const isAbove = below < CARD_HEIGHT && above > below;
  const room = isAbove ? above : below;
  if (room < MIN_HEIGHT) {
    const maxHeight = Math.min(CARD_HEIGHT, view.height - 2 * EDGE);
    return { left, bottom: EDGE, maxHeight };
  }
  const maxHeight = Math.min(CARD_HEIGHT, room);
  return isAbove
    ? { left, bottom: view.height - top + GAP, maxHeight }
    : { left, top: bottom + GAP, maxHeight };
}
