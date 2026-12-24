/**
 * Where a link inside the PDF goes: resting the pointer on a citation, a
 * figure or a section reference shows that place of its page in a card, with
 * a note card's delays and closing rules (`note-hover.ts`). The links tell
 * which one is under the pointer (`pointAtLink`); `LinkPeek`, mounted once in
 * the Stage's overlay, draws the card.
 */
import type { PageDestination, PageRef } from "@embedpdf/engine-core/public";
import { Anchored } from "@embedpdf/react/anchored";
import { useRender } from "@embedpdf/react/render";
import { useDocuments } from "@embedpdf/react/runtime";
import type React from "react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { peekPoint } from "../shared/link-peek";
import type { PageLinkRect } from "../shared/page-link-clusters";
import { createNoteHover } from "../shared/note-hover";
import { PeekPictures, type PeekPicture } from "./link-peek-picture";
import { isInNoteCard, NOTE_CARD_CLASS } from "./note-card-target";
import { currentPageColors, onPageColorsChange } from "./page-colors";
import { useTextAccess } from "./text-access";
import { t } from "@workshop/l10n";

export interface PeekTarget {
  /** One per link. */
  key: string;
  /** The part of the link under the pointer, on its page. */
  anchor: { page: PageRef; bounds: PageLinkRect };
  destination: PageDestination;
  /** The destination's page, from 1. */
  pageNumber: number;
  /** CSS pixels per point of the pages. */
  scale: number;
  /** The viewer's size, and the height free above or below the link. */
  view: { width: number; height: number };
  room: number;
}

const targets = new Map<string, PeekTarget>();
const listeners = new Set<() => void>();
let shown: PeekTarget | undefined;

const hover = createNoteHover({
  schedule: (run, ms) => {
    const handle = window.setTimeout(run, ms);
    return { cancel: () => window.clearTimeout(handle) };
  },
  onChange: (key) => {
    shown = key === undefined ? undefined : targets.get(key);
    listeners.forEach((listener) => listener());
  },
});

/** The pointer moved over a link to a place in the PDF. */
export function pointAtLink(target: PeekTarget): void {
  targets.set(target.key, target);
  hover.pointerOver(target.key);
}

export function leaveLink(): void {
  hover.pointerOver(undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function LinkPeek(): React.JSX.Element | null {
  const target = useSyncExternalStore(subscribe, () => shown);
  useCloseOnInput();
  const drawn = usePeekPicture(target);
  // Nothing until the picture is drawn (or cannot be), so the card does not grow.
  if (!target || drawn?.target !== target) {
    return null;
  }
  const page = t("Page {0}", String(target.pageNumber));
  return (
    <Anchored anchor={target.anchor} placement="bottom-start" gap={4}>
      <div
        className={`${NOTE_CARD_CLASS} link-peek`}
        role="tooltip"
        onPointerEnter={() => hover.cardEntered()}
        onPointerLeave={() => hover.cardLeft()}
      >
        {drawn.picture && (
          <img
            src={drawn.picture.url}
            width={drawn.picture.width}
            height={drawn.picture.height}
            alt={page}
            draggable={false}
          />
        )}
        <div className="link-peek-page">{page}</div>
      </div>
    </Anchored>
  );
}

/** Draw the shown link's destination; a card closed or changed cancels it. */
function usePeekPicture(target: PeekTarget | undefined) {
  const render = useRender();
  const text = useTextAccess();
  const documents = useDocuments();
  const pictures = useMemo(
    () => (text ? new PeekPictures(render, text) : null),
    [render, text],
  );
  useEffect(() => () => pictures?.dispose(), [pictures]);
  const [drawn, setDrawn] = useState<{
    target: PeekTarget;
    picture: PeekPicture | undefined;
  }>();
  useEffect(() => {
    const page = target && documents.getPage(target.destination.page);
    if (!page || !pictures) {
      return;
    }
    const controller = new AbortController();
    const request = {
      page,
      point: peekPoint(target.destination),
      scale: target.scale,
      dpr: window.devicePixelRatio,
      view: target.view,
      room: target.room,
      colors: currentPageColors(),
    };
    void pictures.draw(request, controller.signal).then((picture) => {
      if (!controller.signal.aborted) {
        setDrawn({ target, picture });
      }
    });
    return () => controller.abort();
  }, [target, pictures, documents]);
  return drawn;
}

/**
 * As a note card closes: a press outside it, a wheel, or the pointer leaving
 * the viewer. Also any key, which may scroll the link away from under the
 * pointer, and new page colours, which the picture is not in. A link that goes
 * away with the pointer on it tells nothing, but what takes it away is one of
 * these.
 */
function useCloseOnInput(): void {
  useEffect(() => {
    const dismiss = (): void => hover.dismiss();
    const onPress = (event: PointerEvent): void => {
      if (!isInNoteCard(event.target)) {
        hover.dismiss();
      }
    };
    const onOut = (event: PointerEvent): void => {
      if (!event.relatedTarget) {
        hover.pointerOver(undefined);
      }
    };
    const added = [
      ["pointerdown", onPress],
      ["wheel", dismiss],
      ["keydown", dismiss],
      ["pointerout", onOut],
    ] as [string, EventListener][];
    const options = { capture: true, passive: true };
    for (const [type, listener] of added) {
      document.addEventListener(type, listener, options);
    }
    const unwatchColors = onPageColorsChange(dismiss);
    return () => {
      unwatchColors();
      hover.dismiss();
      for (const [type, listener] of added) {
        document.removeEventListener(type, listener, true);
      }
    };
  }, []);
}
