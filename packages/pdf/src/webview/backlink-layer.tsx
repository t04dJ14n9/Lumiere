import { usePage, type PageRef } from "@embedpdf/react/runtime";
import type React from "react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { groupPlaces, type BacklinkGroup } from "../shared/backlink-groups";
import type { PdfBacklinkHit } from "../shared/pdf-backlink-index";
import { BacklinkOverlay } from "./backlink-overlay";
import { backlinkState, onBacklinkChange } from "./backlink-store";
import { namesPlace, placeRects } from "./place-rects";
import { usePlaceSource, type PlaceSource } from "./place-source";
import { currentViewSettings, onViewSettingsChange } from "./reading-position";

/**
 * Vault backlink overlays on one page: resolve each link's place to the
 * page's line boxes or a box (`place-rects.ts`), paint above hard-written annotations, hover shows the note
 * path, click opens that note at the link. Overlays are never a mark the
 * context menu acts on.
 */
export function BacklinkLayer(): React.JSX.Element | null {
  const page = usePage();
  const source = usePlaceSource();
  const { hits } = useSyncExternalStore(onBacklinkChange, backlinkState);
  const [overlays, setOverlays] = useState<BacklinkGroup[]>([]);
  // A new palette repaints: the overlays read their colour as they render.
  useSyncExternalStore(
    onViewSettingsChange,
    () => currentViewSettings().linkColors,
  );
  const pageNumber = page.pageIndex + 1;
  const pageHits = useMemo(
    () => hits.filter((hit) => hit.page === pageNumber && namesPlace(hit)),
    [hits, pageNumber],
  );

  useEffect(() => {
    if (!source || pageHits.length === 0) {
      setOverlays([]);
      return;
    }
    let live = true;
    void resolvePage(source, page.ref, pageHits).then((next) => {
      if (live) {
        setOverlays(next);
      }
    });
    return () => {
      live = false;
    };
  }, [source, page.ref, pageHits]);

  if (overlays.length === 0) {
    return null;
  }
  return (
    <>
      {overlays.map((overlay) => (
        <BacklinkOverlay
          key={overlay.key}
          group={overlay}
          scale={page.transform.viewScale}
        />
      ))}
    </>
  );
}

/** The overlays of a page's hits; none for a place that is not on it. */
async function resolvePage(
  source: PlaceSource,
  page: PageRef,
  hits: readonly PdfBacklinkHit[],
): Promise<BacklinkGroup[]> {
  const places = await Promise.all(
    hits.map(async (hit) => {
      const found = await placeRects(source, page, hit);
      return found ? [{ hit, ...found }] : [];
    }),
  );
  return groupPlaces(places.flat());
}
