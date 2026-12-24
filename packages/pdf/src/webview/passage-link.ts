import { useDocuments, type PageRef } from "@embedpdf/react/runtime";
import { useCallback, useEffect, useRef } from "react";
import type { PageRect } from "../shared/geometry";
import type { PdfLocation, PdfPlace } from "../shared/pdf-location";
import type { Navigation } from "./navigation";
import { namesPlace, placeRects } from "./place-rects";
import {
  useOpenPlaceSource,
  usePlaceSource,
  type PlaceSource,
} from "./place-source";

/**
 * The boxes of the place a link names on a page, in points from the page's
 * top-left; undefined when it is not there. It is the resolver the backlink
 * overlays use (`place-rects.ts`), run for the one page a link opens.
 */
export async function placeBoxes(
  source: PlaceSource,
  page: PageRef,
  place: PdfPlace,
): Promise<PageRect[] | undefined> {
  const found = await placeRects(source, page, place);
  return found?.rects.map(({ x, y, w, h }): PageRect => [x, y, x + w, y + h]);
}

/** A place waiting for the document: where, which, and the navigation it belongs to. */
interface PendingPlace {
  page: number;
  place: PdfPlace;
  /** The navigation intent of the jump that asked; the reader moving on retires it. */
  intent: number;
}

/** A box alone is shown in the move itself (`navigation.ts`): there is nothing to find. */
function needsFinding(location: PdfLocation): boolean {
  return namesPlace(withoutViewRect(location));
}

function withoutViewRect(location: PdfLocation): PdfLocation {
  const rest = { ...location };
  delete rest.viewRect;
  return rest;
}

/**
 * `navigation.show` that also takes a location's place into view: the page
 * is shown at once (it is where the link falls back to), then the place is
 * found on it, scrolled to near the top and flashed. A reader who has
 * scrolled, clicked or pressed a key meanwhile keeps their place (the
 * navigation intent has moved on).
 */
export function useShowWithPlace(
  navigation: Pick<Navigation, "show" | "revealPassage" | "intent">,
): Navigation["show"] {
  const source = usePlaceSource();
  useOpenPlaceSource(source);
  const documents = useDocuments();
  const latest = useRef({ source, documents, navigation });
  latest.current = { source, documents, navigation };
  const pending = useRef<PendingPlace | undefined>(undefined);
  const resolve = useCallback((): void => {
    const target = pending.current;
    const { source, documents, navigation } = latest.current;
    const ref = target && documents.getPage(target.page - 1)?.ref;
    if (!target || !source || !ref) {
      return;
    }
    pending.current = undefined;
    void placeBoxes(source, ref, target.place).then((boxes) => {
      if (boxes && navigation.intent.owns(target.intent)) {
        navigation.revealPassage(target.page, boxes);
      }
    });
  }, []);
  // The text plugin can be there a moment after the first location.
  useEffect(resolve, [source, resolve]);
  return useCallback(
    (location: PdfLocation, top?: number, left?: number, instant?: boolean) => {
      const find = needsFinding(location);
      // The words or numbers come before a box the same link carries, so the
      // move does not take the box: it would flash it at once.
      const shown =
        find && location.viewRect ? withoutViewRect(location) : location;
      latest.current.navigation.show(shown, top, left, instant);
      if (find) {
        pending.current = {
          page: location.page,
          place: location,
          intent: latest.current.navigation.intent.current(),
        };
        resolve();
      }
    },
    [resolve],
  );
}
