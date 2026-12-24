import { SelectionToken } from "@embedpdf/plugin-selection/contract";
import { useOptionalCapability } from "@embedpdf/react/runtime";
import type React from "react";
import { useCallback, useEffect, useRef } from "react";
import {
  createDeferredOpen,
  isOpenClick,
  type DeferredOpen,
  type ScreenPoint,
  type Timers,
} from "../shared/backlink-click";
import type { BacklinkGroup } from "../shared/backlink-groups";
import { linkColor } from "../shared/link-colors";
import { backlinkCard } from "./backlink-card-state";
import { postToHost } from "./host";
import { currentViewSettings } from "./reading-position";

const BROWSER_TIMERS: Timers = {
  set: (run, delayMs) => window.setTimeout(run, delayMs),
  clear: (handle) => window.clearTimeout(handle as number),
};

/**
 * The highlighted lines of a passage notes link to, in the colour a link gives
 * it. Resting the pointer on them shows what the notes say
 * (`backlink-card.tsx`). A click opens the note, or with several links the
 * card to choose from (see `isOpenClick` for which clicks count). A
 * right-click on a line still reaches a mark beneath it: the context menu
 * finds marks by where it opened (mark-menu.ts).
 */
export function BacklinkOverlay({
  group,
  scale,
}: {
  group: BacklinkGroup;
  scale: number;
}): React.JSX.Element {
  const [hit] = group.hits;
  const clicks = useOverlayClicks(group);
  const hover = useOverlayHover(group);
  const color = linkColor(group.color, currentViewSettings().linkColors);
  return (
    <div
      className={`pdf-backlink-overlay${group.outline ? " outline" : ""}`}
      data-note-path={hit.notePath}
      data-note-uri={hit.noteUri}
      data-link-offset={hit.linkOffset}
      style={
        color
          ? ({ "--backlink-color": color } as React.CSSProperties)
          : undefined
      }
      {...clicks}
    >
      {group.rects.map((rect, index) => (
        <div
          key={index}
          className="pdf-backlink-overlay-line"
          {...hover}
          style={{
            left: rect.x * scale,
            top: rect.y * scale,
            width: rect.w * scale,
            height: rect.h * scale,
          }}
        />
      ))}
    </div>
  );
}

/** Tell the card when the pointer is on the highlight, and what it shows now. */
function useOverlayHover(
  group: BacklinkGroup,
): Pick<
  React.HTMLAttributes<HTMLDivElement>,
  "onPointerEnter" | "onPointerLeave"
> {
  useEffect(() => backlinkCard.update(group), [group]);
  // By its place, not by this object: a re-push draws the same highlight anew.
  const latest = useRef(group);
  latest.current = group;
  useEffect(() => () => backlinkCard.gone(latest.current), []);
  return {
    onPointerEnter(event) {
      // A held button is a drag (a selection being made), which shows no card.
      if (!event.buttons) {
        const anchor = event.currentTarget.parentElement!;
        backlinkCard.pointerOn({ group, anchor });
      }
    },
    onPointerLeave: () => backlinkCard.pointerOff(),
  };
}

/**
 * Open the note on a plain click only. The press also starts a selection (it
 * bubbles to the page), so a double-click or a drag along the line must
 * select, not navigate: a click that moved, followed a first one, or left a
 * selection is ignored, and the first click of what may become a double-click
 * opens after the double-click interval, unless a second press arrives.
 * With several links there is nothing to wait for: the card, which covers no
 * line of the highlight, shows at once.
 */
function useOverlayClicks(
  group: BacklinkGroup,
): Pick<React.HTMLAttributes<HTMLDivElement>, "onPointerDown" | "onClick"> {
  const hasSelection = useHasTextSelection();
  const pressedAt = useRef<ScreenPoint | undefined>(undefined);
  const deferred = useRef<DeferredOpen | undefined>(undefined);
  deferred.current ??= createDeferredOpen(BROWSER_TIMERS);
  const pending = deferred.current;
  useEffect(() => () => pending.cancel(), [pending]);
  return {
    onPointerDown(event) {
      pending.cancel();
      // A card still waiting to open would pop up over what the press does.
      backlinkCard.dismiss();
      pressedAt.current =
        event.button === 0 ? { x: event.clientX, y: event.clientY } : undefined;
    },
    onClick(event) {
      const gesture = {
        pressedAt: pressedAt.current,
        clickedAt: { x: event.clientX, y: event.clientY },
        detail: event.detail,
        hasSelection: hasSelection(),
      };
      pressedAt.current = undefined;
      if (!isOpenClick(gesture)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const [hit, other] = group.hits;
      if (other) {
        const anchor = event.currentTarget;
        backlinkCard.openNow({ group, anchor });
        return;
      }
      pending.schedule(() => {
        // A selection made while waiting is the user's next gesture.
        if (!hasSelection()) {
          postToHost({
            type: "openBacklinkNote",
            noteUri: hit.noteUri,
            linkOffset: hit.linkOffset,
          });
        }
      });
    },
  };
}

/** Whether EmbedPDF holds a text selection now (read when asked). */
function useHasTextSelection(): () => boolean {
  const selection = useOptionalCapability(SelectionToken);
  return useCallback(() => selection?.hasSelection() ?? false, [selection]);
}
