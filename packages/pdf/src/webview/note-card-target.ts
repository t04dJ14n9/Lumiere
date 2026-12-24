/** The note card's class (note-card.tsx): what pointer and copy handlers recognise. */
export const NOTE_CARD_CLASS = "note-card";

/** Whether an event happened inside a note card. */
export function isInNoteCard(target: EventTarget | null): boolean {
  return (elementOf(target)?.closest(`.${NOTE_CARD_CLASS}`) ?? null) !== null;
}

/**
 * Whether a wheel scrolls a note card rather than the pages: it turns over
 * the card, and is not a pinch or Ctrl+wheel, which still zooms the pages.
 */
export function scrollsNoteCard(event: WheelEvent): boolean {
  return !event.ctrlKey && !event.metaKey && isInNoteCard(event.target);
}

/**
 * Whether what is under the pointer shows a card of its own: a highlight of
 * notes' links (backlink-overlay.tsx), or a link inside the PDF (link-peek.tsx).
 * A mark under it then shows none (one card, not two); its note icon still does.
 */
export function hasOwnCard(target: EventTarget | null): boolean {
  const own = '.pdf-backlink-overlay, .page-link[href^="#page="]';
  return (elementOf(target)?.closest(own) ?? null) !== null;
}

/** The element an event target is, or the one a text node is in. */
function elementOf(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }
  return target instanceof Node ? target.parentElement : null;
}

/** The attribute a note icon (note-badges.tsx) names its mark by. */
export const NOTE_KEY_ATTRIBUTE = "data-note-key";

/** The mark a note icon under the pointer stands for, if the pointer is on one. */
export function noteKeyOfBadge(target: EventTarget | null): string | undefined {
  return (
    elementOf(target)
      ?.closest(`[${NOTE_KEY_ATTRIBUTE}]`)
      ?.getAttribute(NOTE_KEY_ATTRIBUTE) ?? undefined
  );
}
