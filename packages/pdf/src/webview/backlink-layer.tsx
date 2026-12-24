import { usePage } from "@embedpdf/react/runtime";
import type React from "react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { groupPlaces, type BacklinkGroup } from "../shared/backlink-groups";
import { BacklinkOverlay } from "./backlink-overlay";
import { backlinkState, onBacklinkChange } from "./backlink-store";
import { namesPlace, resolvePlaces } from "./place-rects";
import { usePlaceSource } from "./place-source";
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
    void resolvePlaces({
      source,
      page: page.ref,
      hits: pageHits,
      paint: (places) => {
        if (live) {
          setOverlays(groupPlaces(places));
        }
      },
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
