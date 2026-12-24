import type { PageRef } from "@embedpdf/engine";
import type { Annotation } from "@embedpdf/engine-core/public";
import { RenderToken } from "@embedpdf/plugin-render/contract";
import {
  SelectionToken,
  type SelectionCapability,
  type TextRange,
} from "@embedpdf/plugin-selection/contract";
import { useDocuments, useOptionalCapability } from "@embedpdf/react/runtime";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import type { PageRect } from "../shared/geometry";
import {
  copiedText,
  type PagePassage,
  type RegionSelection,
} from "../shared/selection";
import { isEditableTarget } from "./editable-target";
import { isInNoteCard } from "./note-card-target";
import { reportToHost } from "./host";
import { followMenuContext } from "./menu-context";
import type { NoteSources } from "./note-text";
import { readRegionDetails } from "./region-details";
import { onRegionEnd, type RegionEnd } from "./region-drag";
import { readPassages, type SelectedPageRef } from "./selection-passages";
import { useTextAccess } from "./text-access";

/** Report a mark as the selection, or `undefined` to drop it. */
export type SetAnnotationRegion = (
  next: RegionSelection | undefined,
  mark?: Annotation,
) => void;

/** What the tracker needs from the open document. */
export interface SelectionSource {
  /** The 1-based page a page identity is at; undefined for a page the document lacks. */
  pageNumberOf(page: PageRef): number | undefined;
  /**
   * The text inside a region of a 1-based page (under the lines of the mark
   * it is the box of), and a snapshot of it.
   */
  readDetails(
    page: number,
    rect: PageRect,
    mark?: Annotation,
  ): ReturnType<typeof readRegionDetails>;
  /** How a note's link names the selected text on each page (Copy Link for Notes). */
  readPassages(
    range: TextRange,
    pages: readonly SelectedPageRef[],
  ): Promise<PagePassage[]>;
}

/**
 * Keep the extension informed of what is selected: text, selected with
 * EmbedPDF's text selection, or a region dragged over empty page space.
 * A region is reported at once, then again with the text inside it and a
 * PNG snapshot once they are read. Copy Link for Agent then hands over whatever was
 * reported last, waiting for a region's details if they are still coming.
 */
export function useSelectionReporting(
  /** A context menu opens: whether it is on a mark (`mark-menu.ts`). */
  menuOnMark?: (event: MouseEvent) => boolean,
) {
  const selection = useOptionalCapability(SelectionToken);
  const render = useOptionalCapability(RenderToken);
  const text = useTextAccess();
  const documents = useDocuments();
  const [region, setRegion] = useState<RegionSelection>();
  const tracker = useRef<SelectionTracker | undefined>(undefined);
  tracker.current ??= new SelectionTracker(setRegion);
  const state = tracker.current;
  const extra = useRef(menuOnMark);
  extra.current = menuOnMark;
  const source = useMemo<SelectionSource>(
    () => ({
      pageNumberOf: (page) => {
        const index = documents.getPageIndex(page);
        return index < 0 ? undefined : index + 1;
      },
      readDetails: (page, rect, mark) => {
        const info = documents.getPage(page - 1);
        return info
          ? readRegionDetails(
              { text, render, rotation: info.rotation },
              info.ref,
              rect,
              mark,
            )
          : Promise.resolve({ text: "" });
      },
      readPassages: (range, pages) =>
        text ? readPassages(text, range, pages) : Promise.resolve([]),
    }),
    [documents, text, render],
  );
  useEffect(
    () => (selection ? state.follow(selection, source) : undefined),
    [state, selection, source],
  );
  useCopiedText(state);
  useSelectionMenuContext(selection, extra);
  /** Report the selection now: the extension asks before Copy Link for Agent. */
  const reportNow = useCallback((): void => {
    void state.reportSelection(selection);
  }, [state, selection]);
  /** Clear whatever is selected, text or region (Escape). */
  const clear = useCallback((): void => {
    if (state.region) {
      // Escape always clears the host region (user asked to clear), including
      // the mark a context menu was opened on.
      state.changeRegion(undefined);
    }
    // Reported to the extension by the selection change handler.
    selection?.clear();
  }, [state, selection]);
  const setAnnotationRegion = useCallback<SetAnnotationRegion>(
    (next, mark) => {
      state.setAnnotationRegion(next, mark);
    },
    [state],
  );
  const noteSources = useNoteSources(selection, source, state);
  return { region, clear, reportNow, setAnnotationRegion, noteSources };
}

/** What Copy Link for Notes reads of the selection (`note-text.ts`). */
function useNoteSources(
  selection: SelectionCapability | null,
  source: SelectionSource,
  state: SelectionTracker,
) {
  return useCallback(
    (): Pick<NoteSources, "selection" | "selected" | "region"> => ({
      selection,
      selected: () => (selection ? selectedPages(selection, source) : []),
      region: () => state.settledRegion(),
    }),
    [selection, source, state],
  );
}

function useSelectionMenuContext(
  selection: SelectionCapability | null,
  extra: MutableRefObject<((event: MouseEvent) => boolean) | undefined>,
): void {
  useEffect(
    () =>
      followMenuContext(document, (event) => {
        const hasTextSelection = Boolean(selection?.hasSelection());
        // Selected text wins: the menu marks it, wherever it was opened.
        const hasAnnotationSelection =
          !hasTextSelection && Boolean(extra.current?.(event));
        return { hasTextSelection, hasAnnotationSelection };
      }),
    [selection, extra],
  );
}

/** What is selected, as last reported to the extension. */
export class SelectionTracker {
  region: RegionSelection | undefined;
  /** The selected text, for Cmd/Ctrl+C. */
  selectedText: string | undefined;
  /** The region's details being read, if any. */
  private regionDetails: Promise<void> | undefined;
  /** The annotation `region` is the box of, while it is a mark. */
  private mark: Annotation | undefined;
  /** The open document, while `follow` is on. */
  private source: SelectionSource | undefined;
  /**
   * True while `region` is the mark a context menu was opened on
   * (`setAnnotationRegion`). An empty click or a cancelled region must not
   * clear it; `mark-menu.ts` clears it.
   */
  private annotationOwned = false;

  constructor(
    private readonly setRegion: (region: RegionSelection | undefined) => void,
  ) {}

  /** The region, once its text has been read, and the mark it is of. */
  async settledRegion(): Promise<{
    region?: RegionSelection;
    mark?: Annotation;
  }> {
    await this.regionDetails;
    const { region, mark } = this;
    return {
      ...(region ? { region } : {}),
      ...(region?.mark && mark ? { mark } : {}),
    };
  }

  changeRegion(next: RegionSelection | undefined): void {
    if (!next) {
      this.annotationOwned = false;
    }
    this.region = next;
    this.setRegion(next);
    reportToHost({ selection: { selection: next ?? null } });
  }

  /**
   * The mark a context menu was opened on uses the same region channel as
   * dragged regions, so Copy Link for Agent hands it over and textCleared /
   * reportSelection / ensureSelection stay consistent.
   */
  setAnnotationRegion(
    next: RegionSelection | undefined,
    mark?: Annotation,
  ): void {
    this.annotationOwned = next !== undefined;
    this.mark = mark;
    this.changeRegion(next);
    this.regionDetails =
      next && this.source
        ? this.readDetails(this.source, next, mark)
        : undefined;
  }

  /** Follow EmbedPDF's selection events and VSCodian's region gestures; returns how to stop. */
  follow(selection: SelectionCapability, source: SelectionSource): () => void {
    this.source = source;
    if (!selection.hasSelection()) {
      // Each document starts with nothing selected, which the extension is
      // told (it may still hold the last document's selection). EmbedPDF 2
      // said so itself, with a selection change as the document opened.
      this.textCleared();
    }
    const stops = [
      // A gesture that ends with a selection: never a programmatic one.
      selection.onCommitted(() => this.textSelected(selection)),
      selection.onCleared(() => this.textCleared()),
      onRegionEnd((end) => this.regionEnded(end)),
    ];
    return () => {
      this.source = undefined;
      stops.forEach((stop) => stop());
    };
  }

  /**
   * Make sure the extension has the selection before Copy Link for Agent. A
   * text selection is reported when the drag ends, after an asynchronous text
   * read; a click right after the drag could beat that report, so the text is
   * re-read and reported first. A region waits for its text and snapshot.
   * Nothing selected is reported too: the extension waits for an answer
   * before copying a page-only link. Messages arrive in order.
   */
  async reportSelection(
    selection: SelectionCapability | null | undefined,
  ): Promise<void> {
    if (selection?.hasSelection()) {
      await reportText(selection, this.source);
    } else if (this.region) {
      await this.regionDetails;
    } else {
      reportToHost({ selection: { selection: null } });
    }
  }

  private textSelected(selection: SelectionCapability): void {
    const selected = rangeKey(selection.getRange());
    if (!selected) {
      return;
    }
    if (this.region) {
      this.changeRegion(undefined);
    }
    // Until this read ends, Cmd/Ctrl+C must not copy the selection it replaces.
    this.selectedText = undefined;
    void reportText(selection, this.source).then((text) => {
      // A newer selection's read may have finished first.
      if (rangeKey(selection.getRange()) === selected) {
        this.selectedText = text;
      }
    });
  }

  private textCleared(): void {
    this.selectedText = undefined;
    if (!this.region) {
      reportToHost({ selection: { selection: null } });
    }
  }

  private regionEnded(end: RegionEnd): void {
    if (end.kind === "click") {
      // A click clears a dragged region, as it did without the tool.
      if (this.region && !this.annotationOwned) {
        this.changeRegion(undefined);
      }
      return;
    }
    const page = this.source?.pageNumberOf(end.page);
    if (!this.source || page === undefined) {
      return;
    }
    const region: RegionSelection = { kind: "region", page, rect: end.rect };
    this.annotationOwned = false;
    this.changeRegion(region);
    this.regionDetails = this.readDetails(this.source, region);
  }

  /** Report the region again with its text and snapshot, unless replaced meanwhile. */
  private readDetails(
    source: SelectionSource,
    region: RegionSelection,
    mark?: Annotation,
  ): Promise<void> {
    return source.readDetails(region.page, region.rect, mark).then(
      ({ text, image, passage }) => {
        if (this.region !== region) {
          return;
        }
        const detailed: RegionSelection = {
          ...region,
          ...(text ? { text } : {}),
        };
        this.region = detailed;
        this.setRegion(detailed);
        reportToHost({
          selection: {
            selection: detailed,
            ...(image ? { image } : {}),
            ...(passage
              ? { passages: [{ page: region.page, fragment: passage }] }
              : {}),
          },
        });
      },
      () => undefined,
    );
  }
}

/**
 * The text selection is drawn by EmbedPDF, not the browser, so answer the
 * copy command (Cmd/Ctrl+C) with the selected text ourselves.
 */
function useCopiedText(state: SelectionTracker): void {
  useEffect(() => {
    const onCopy = (event: ClipboardEvent): void => {
      const text = state.selectedText;
      if (
        !text ||
        !event.clipboardData ||
        isEditableTarget(event.target) ||
        // Text selected in a note card copies as the browser copies it.
        isInNoteCard(event.target)
      ) {
        return;
      }
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
    };
    document.addEventListener("copy", onCopy);
    return () => document.removeEventListener("copy", onCopy);
  }, [state]);
}

/**
 * Which selection this is: its first and last character. The selection's
 * objects are made again whenever a page's geometry arrives, so they say
 * nothing about whether the selection itself changed.
 */
function rangeKey(range: TextRange | null): string | undefined {
  return range
    ? `${range.start.page.objectNumber}:${range.start.index}-${range.end.page.objectNumber}:${range.end.index}`
    : undefined;
}

/**
 * Read the selected text and its line boxes, report them (on one line, with
 * how a note's link names the text on each page), and return the text as
 * Cmd/Ctrl+C copies it (`copiedText`). The engine reads asynchronously,
 * slowly while it renders pages, so a selection cleared or replaced meanwhile
 * is not reported. A PDF that forbids copying has no text to report.
 */
async function reportText(
  selection: SelectionCapability,
  source: SelectionSource | undefined,
): Promise<string | undefined> {
  const range = selection.getRange();
  const selected = rangeKey(range);
  if (!range || !selected || !source) {
    return undefined;
  }
  // The pages' text is read beside the selected text: the one read starts
  // the other's page reads, so the report is not held up by it.
  const passages = source.readPassages(range, selectedPages(selection, source));
  let lines: string;
  try {
    lines = await selection.readText();
  } catch {
    return undefined;
  }
  const named = await passages;
  if (rangeKey(selection.getRange()) !== selected) {
    return undefined;
  }
  const text = lines.replace(/\s+/gu, " ").trim();
  const pages = selectedPages(selection, source).map(({ number, rects }) => ({
    page: number,
    rects,
  }));
  if (text && pages.length > 0) {
    reportToHost({
      selection: {
        selection: { kind: "text", text, pages },
        ...(named.length > 0 ? { passages: named } : {}),
      },
    });
  }
  return text ? copiedText(lines) : undefined;
}

/** The pages the selection has line boxes on, with their numbers and boxes. */
function selectedPages(
  selection: SelectionCapability,
  source: SelectionSource,
): (SelectedPageRef & { rects: PageRect[] })[] {
  return selection.getSnapshot().pages.flatMap(({ page, segments }) => {
    const number = source.pageNumberOf(page);
    return number === undefined || segments.length === 0
      ? []
      : [
          {
            ref: page,
            number,
            rects: segments.map(({ rect }) => toPageRect(rect)),
          },
        ];
  });
}

function toPageRect(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): PageRect {
  return [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height];
}
