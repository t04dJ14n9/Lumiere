import { t } from "@workshop/l10n";
import type React from "react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { placeCard } from "../shared/card-place";
import { renderNote } from "../shared/mark-note";
import { noteBlock } from "../shared/note-preview";
import type { NoteWindow } from "../shared/note-window";
import type { PdfBacklinkHit } from "../shared/pdf-backlink-index";
import { backlinkCard, type CardTarget } from "./backlink-card-state";
import { postToHost } from "./host";
import { openLink } from "./note-card";
import { NOTE_CARD_CLASS } from "./note-card-target";
import { requestNotePreview } from "./note-previews";

/**
 * What the notes say about the highlight under the pointer: one entry for each
 * link, with the note's name and the text around the link. Mounted once. It is
 * a card like a mark's note card (and counts as one for the pointer and copy
 * handlers), kept in the body, out of the pages' transforms and listeners.
 */
export function BacklinkCard(): React.JSX.Element | null {
  const target = useSyncExternalStore(
    backlinkCard.subscribe,
    backlinkCard.shown,
  );
  useDismissal(target !== undefined);
  return target ? createPortal(<Card {...target} />, document.body) : null;
}

function Card({ group, anchor }: CardTarget): React.JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => placeBeside(card.current!, anchor), [anchor]);
  useCloseWhenMoved(anchor);
  return (
    <div
      ref={card}
      className={`${NOTE_CARD_CLASS} backlink-card`}
      role="dialog"
      aria-label={t("Notes that link here")}
      onPointerEnter={() => backlinkCard.cardEntered()}
      onPointerLeave={() => backlinkCard.cardLeft()}
    >
      {group.hits.map((hit) => (
        <Entry key={`${hit.linkOffset} ${hit.noteUri}`} hit={hit} />
      ))}
    </div>
  );
}

function placeBeside(card: HTMLElement, anchor: Element): void {
  const { left, top, bottom, maxHeight } = placeCard(
    [...anchor.children].map((line) => line.getBoundingClientRect()),
    { width: window.innerWidth, height: window.innerHeight },
  );
  const px = (value: number | undefined) =>
    value === undefined ? "" : `${value}px`;
  Object.assign(card.style, {
    left: px(left),
    top: px(top),
    bottom: px(bottom),
    maxHeight: px(maxHeight),
  });
}

/**
 * Close the card when its highlight moves from under it: a zoom or a jump the
 * extension asks for, or a resize, which no press or scroll announces.
 */
function useCloseWhenMoved(anchor: Element): void {
  useEffect(() => {
    const place = () => {
      const line = anchor.firstElementChild?.getBoundingClientRect();
      return line ? [line.x, line.y, line.width] : [];
    };
    const from = place();
    let frame = requestAnimationFrame(function watch() {
      if (place().some((at, index) => Math.abs(at - from[index]!) > 1)) {
        backlinkCard.dismiss();
      } else {
        frame = requestAnimationFrame(watch);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [anchor]);
}

function Entry({ hit }: { hit: PdfBacklinkHit }): React.JSX.Element {
  const [preview, setPreview] = useState<NoteWindow>();
  useEffect(() => requestNotePreview(hit, setPreview), [hit]);
  const block = preview && noteBlock(preview, hit.textFragment);
  const html = block ? renderNote(block) : undefined;
  const name = hit.notePath
    .slice(hit.notePath.lastIndexOf("/") + 1)
    .replace(/\.(?:md|markdown)$/iu, "");
  const open = (event: React.MouseEvent) => {
    if (event.target instanceof Element && event.target.closest("a")) {
      openLink(event);
    } else if (window.getSelection()?.isCollapsed !== false) {
      // Text dragged over to copy is not a click on the entry.
      backlinkCard.dismiss();
      const { noteUri, linkOffset } = hit;
      postToHost({ type: "openBacklinkNote", noteUri, linkOffset });
    }
  };
  return (
    <div className="backlink-entry" data-note-uri={hit.noteUri} onClick={open}>
      <button
        type="button"
        className="backlink-entry-name"
        title={hit.notePath}
      >
        {name}
      </button>
      {html && (
        <div
          className="note-card-body"
          // Rendered with raw HTML off, images off and only web links: see mark-note.ts.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
}

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
]);

/** A press or a scroll outside the card closes it, and so does Escape. */
function useDismissal(isShown: boolean): void {
  useEffect(() => {
    if (!isShown) {
      return;
    }
    const outside = (event: Event) => {
      const at = event.target instanceof Element ? event.target : null;
      if (!at?.closest(".backlink-card")) {
        backlinkCard.dismiss();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      // The Stage moves the pages itself, with no scroll event for a key.
      if (event.key === "Escape") {
        backlinkCard.dismiss();
      } else if (SCROLL_KEYS.has(event.key)) {
        outside(event);
      }
    };
    const stop = new AbortController();
    const options = { capture: true, passive: true, signal: stop.signal };
    document.addEventListener("pointerdown", outside, options);
    document.addEventListener("wheel", outside, options);
    document.addEventListener("scroll", outside, options);
    document.addEventListener("keydown", onKey, options);
    // A narrower window can cut off a card whose highlight stays put.
    window.addEventListener("resize", () => backlinkCard.dismiss(), options);
    return () => stop.abort();
  }, [isShown]);
}
