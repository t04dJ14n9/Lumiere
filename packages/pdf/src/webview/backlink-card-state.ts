/**
 * Which highlight's card shows: when, as a mark's note card does
 * (`note-hover.ts`), and beside what. Highlights report the pointer and
 * clicks; `backlink-card.tsx` draws what is shown.
 */
import type { BacklinkGroup } from "../shared/backlink-groups";
import { createNoteHover, type NoteHoverOptions } from "../shared/note-hover";

export interface CardTarget {
  group: BacklinkGroup;
  /** The highlight's element, whose lines the card is placed by. */
  anchor: Element;
}

export function createBacklinkCard(
  schedule: NoteHoverOptions["schedule"],
  isNoteBeingWritten: () => boolean,
) {
  const listeners = new Set<() => void>();
  let pending: CardTarget | undefined;
  let shown: CardTarget | undefined;
  const show = (next: CardTarget | undefined) => {
    shown = next;
    for (const listener of listeners) {
      listener();
    }
  };
  const hover = createNoteHover({
    schedule,
    // The note being written keeps the screen to itself: one card at a time.
    onChange: (key) =>
      show(key === undefined || isNoteBeingWritten() ? undefined : pending),
  });
  return {
    shown: () => shown,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    pointerOn(target: CardTarget): void {
      pending = target;
      hover.pointerOver(keyOf(target.group));
    },
    pointerOff: () => hover.pointerOver(undefined),
    openNow(target: CardTarget): void {
      pending = target;
      hover.open(keyOf(target.group));
    },
    cardEntered: () => hover.cardEntered(),
    cardLeft: () => hover.cardLeft(),
    dismiss: () => hover.dismiss(),
    /** The highlight was drawn again, perhaps with other links. */
    update(group: BacklinkGroup): void {
      if (shown && shown.group !== group && isSame(shown.group, group)) {
        pending = { ...shown, group };
        show(pending);
      }
    },
    gone(group: BacklinkGroup): void {
      // Shown, or still waiting to be.
      if (pending && isSame(pending.group, group)) {
        hover.dismiss();
      }
    },
  };
}

/** Pages can hold highlights at the same places: the page tells them apart. */
function keyOf(group: BacklinkGroup): string {
  return `${group.hits[0].page}:${group.key}`;
}

function isSame(a: BacklinkGroup, b: BacklinkGroup): boolean {
  return keyOf(a) === keyOf(b);
}

/** The viewer's one card. */
export const backlinkCard = createBacklinkCard(
  (run, ms) => {
    const handle = setTimeout(run, ms);
    return { cancel: () => clearTimeout(handle) };
  },
  () => document.querySelector(".note-card.editing") !== null,
);
