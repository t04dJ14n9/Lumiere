/**
 * What finding a link's place reads of the open PDF: the engine's text and
 * page boxes, and PDF.js's text items and annotations, opened on first need
 * from a copy of the file the engine writes out.
 */
import { boundaryTextOffset } from "@embedpdf/engine-core/runtime";
import type { PageTextSnapshot, TextLayout } from "@embedpdf/engine";
import { useDocuments, type PageRef } from "@embedpdf/react/runtime";
import { useEffect } from "react";
import {
  createItemMap,
  type CropBox,
  type ItemMap,
  type PageChar,
} from "../shared/item-map";
import { RecentCache } from "../shared/recent-cache";
import { openPdfJs, type PdfJsDocument } from "./pdfjs";
import { useTextAccess, type TextAccess } from "./text-access";

export interface PlaceSource extends Pick<TextAccess, "textOf" | "layoutOf"> {
  crop(page: PageRef): CropBox | undefined;
  itemMap(page: PageRef): Promise<ItemMap>;
  annotationRect(
    page: PageRef,
    id: string,
  ): Promise<readonly [number, number, number, number] | undefined>;
  /** Lets PDF.js's copy of the document go; a later ask opens it again. */
  dispose(): void;
}

type Documents = ReturnType<typeof useDocuments>;

/** Pages whose item maps are kept, as `text-access.ts` keeps their text. */
const CACHED_PAGES = 64;

/** What the reader typed for a locked PDF: PDF.js needs it too. Never leaves the page. */
let password: string | undefined;

export function rememberPdfPassword(typed: string): void {
  password = typed;
}

function createPlaceSource(
  documents: Documents,
  text: TextAccess,
): PlaceSource {
  let pdfjs: Promise<PdfJsDocument> | undefined;
  const maps = new RecentCache<number, Promise<ItemMap>>(CACHED_PAGES);
  const open = (): Promise<PdfJsDocument> => {
    pdfjs ??= documents
      .download()
      .then((bytes) => openPdfJs(bytes, password))
      .catch((error: unknown) => {
        pdfjs = undefined;
        throw error;
      });
    return pdfjs;
  };
  return {
    textOf: (page) => text.textOf(page),
    layoutOf: (page) => text.layoutOf(page),
    crop(page) {
      const box = documents.getPage(page)?.pdfCropBox;
      return box && [box.left, box.bottom, box.right, box.top];
    },
    itemMap(page) {
      let map = maps.get(page.objectNumber);
      if (!map) {
        map = readItemMap(open(), documents.getPageIndex(page), {
          text: text.textOf(page),
          layout: text.layoutOf(page),
        });
        maps.set(page.objectNumber, map);
        map.catch(() => maps.delete(page.objectNumber));
      }
      return map;
    },
    async annotationRect(page, id) {
      return (await open()).annotationRect(documents.getPageIndex(page), id);
    },
    dispose() {
      void pdfjs?.then(
        (document) => document.destroy(),
        () => undefined,
      );
      pdfjs = undefined;
      maps.clear();
    },
  };
}

async function readItemMap(
  document: Promise<PdfJsDocument>,
  index: number,
  engine: { text: Promise<PageTextSnapshot>; layout: Promise<TextLayout> },
): Promise<ItemMap> {
  const [page, text, layout] = await Promise.all([
    document.then((open) => open.page(index)),
    engine.text,
    engine.layout,
  ]);
  return createItemMap(page.items, pageChars(text, layout), page.crop);
}

/** The engine's characters by their index: text, and the middle of the loose box. */
function pageChars(
  snapshot: PageTextSnapshot,
  layout: TextLayout,
): (PageChar | undefined)[] {
  return Array.from({ length: layout.charCount }, (_, index) => {
    const quad = layout.charQuad(index);
    if (!quad) {
      return undefined;
    }
    const corners = [
      quad.upperLeft,
      quad.upperRight,
      quad.lowerLeft,
      quad.lowerRight,
    ];
    const text = snapshot.text.slice(
      boundaryTextOffset(snapshot, index),
      boundaryTextOffset(snapshot, index + 1),
    );
    return {
      // A boxed character without text is a hyphen PDFium joined at a line end.
      text: text || "-",
      x: corners.reduce((sum, { x }) => sum + x, 0) / 4,
      y: corners.reduce((sum, { y }) => sum + y, 0) / 4,
    };
  });
}

const sources = new WeakMap<TextAccess, PlaceSource>();

/** The open viewer's source, for what is asked from outside React (`text-items.ts`). */
let current: PlaceSource | undefined;

export function openPlaceSource(): PlaceSource | undefined {
  return current;
}

/** The source of the open PDF, one per document; null until it is ready. */
export function usePlaceSource(): PlaceSource | null {
  const documents = useDocuments();
  const text = useTextAccess();
  if (!text) {
    return null;
  }
  const source = sources.get(text) ?? createPlaceSource(documents, text);
  sources.set(text, source);
  return source;
}

/** For the viewer, once: its source answers `openPlaceSource` while it is open. */
export function useOpenPlaceSource(source: PlaceSource | null): void {
  useEffect(() => {
    if (!source) {
      return;
    }
    current = source;
    return () => {
      current = undefined;
      source.dispose();
    };
  }, [source]);
}
