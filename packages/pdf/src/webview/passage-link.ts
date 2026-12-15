import { useDocuments, type PageRef } from "@embedpdf/react/runtime";
import { useCallback, useEffect, useRef } from "react";
import type { PageRect } from "../shared/geometry";
import type { TextFragmentQuery } from "../shared/pdf-backlink-resolve";
import type { PdfLocation } from "../shared/pdf-location";
import { backlinkRects } from "./backlink-rects";
import type { Navigation } from "./navigation";
import { useTextAccess, type TextAccess } from "./text-access";

/**
 * The boxes of the passage a link's text directive names on a page, one per
 * line, in points from the page's top-left; undefined when the page's text
 * cannot be read or the passage is not on it. It is the resolver and the
 * boxes the backlink overlays use (`backlink-rects.ts`), run for the one
 * page a link opens, so a link with no passage reads no text.
 */
export async function passageBoxes(
  text: Pick<TextAccess, "textOf" | "layoutOf">,
  page: PageRef,
  query: TextFragmentQuery,
): Promise<PageRect[] | undefined> {
  try {
    const [snapshot, layout] = await Promise.all([
      text.textOf(page),
      text.layoutOf(page),
    ]);
    return backlinkRects(snapshot, layout, query)?.map(
      ({ x, y, w, h }): PageRect => [x, y, x + w, y + h],
    );
  } catch {
    // Copy or select forbidden by the PDF, or the page gone: the page is shown.
    return undefined;
  }
}

/** A passage waiting for the page text: where, which, and the navigation it belongs to. */
interface PendingPassage {
  page: number;
  query: TextFragmentQuery;
  /** The navigation intent of the jump that asked; the reader moving on retires it. */
  intent: number;
}

/**
 * `navigation.show` that also takes a location's passage into view: the page
 * is shown at once (it is where the link falls back to), then the passage is
 * found on it, scrolled to near the top and flashed. A reader who has
 * scrolled, clicked or pressed a key meanwhile keeps their place (the
 * navigation intent has moved on).
 */
export function useShowWithPassage(
  navigation: Pick<Navigation, "show" | "revealPassage" | "intent">,
): Navigation["show"] {
  const text = useTextAccess();
  const documents = useDocuments();
  const latest = useRef({ text, documents, navigation });
  latest.current = { text, documents, navigation };
  const pending = useRef<PendingPassage | undefined>(undefined);
  const resolve = useCallback((): void => {
    const target = pending.current;
    const { text, documents, navigation } = latest.current;
    const ref = target && documents.getPage(target.page - 1)?.ref;
    if (!target || !text || !ref) {
      return;
    }
    pending.current = undefined;
    void passageBoxes(text, ref, target.query).then((boxes) => {
      if (boxes && navigation.intent.owns(target.intent)) {
        navigation.revealPassage(target.page, boxes);
      }
    });
  }, []);
  // The text plugin can be there a moment after the first location.
  useEffect(resolve, [text, resolve]);
  return useCallback(
    (location: PdfLocation, top?: number, left?: number, instant?: boolean) => {
      latest.current.navigation.show(location, top, left, instant);
      const { textFragment, viewRect } = location;
      if (textFragment && !viewRect) {
        pending.current = {
          page: location.page,
          query: textFragment,
          intent: latest.current.navigation.intent.current(),
        };
        resolve();
      }
    },
    [resolve],
  );
}
