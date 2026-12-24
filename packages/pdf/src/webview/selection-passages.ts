import type { PageRef, PageTextSnapshot, TextLayout } from "@embedpdf/engine";
import { boundaryTextOffset } from "@embedpdf/engine-core/runtime";
import type { TextRange } from "@embedpdf/plugin-selection/contract";
import type { PageRect } from "../shared/geometry";
import { passageFragment } from "../shared/note-link-passage";
import type { TextFragmentQuery } from "../shared/pdf-backlink-resolve";
import { regionRuns } from "../shared/region-text";
import { MAX_PASSAGE_PAGES, type PagePassage } from "../shared/selection";
import { charBounds } from "../shared/text-boxes";

/** A selected page: the engine's identity for it, and its 1-based number. */
export interface SelectedPageRef {
  ref: PageRef;
  number: number;
}

/**
 * How a note's link names the part of a text selection on each of its pages
 * (Copy Link for Notes; `shared/note-link-passage.ts`), worked out against
 * the page text the viewer already holds for the overlays. A page whose text
 * cannot be read (copy forbidden, page gone) or that has no nameable passage
 * is left out, and its link is the page's alone. Pages past
 * `MAX_PASSAGE_PAGES` are not read: a selection that long is not a quote.
 */
export async function readPassages(
  text: { textOf(page: PageRef): Promise<PageTextSnapshot> },
  range: TextRange,
  pages: readonly SelectedPageRef[],
): Promise<PagePassage[]> {
  const found = await Promise.all(
    pages.slice(0, MAX_PASSAGE_PAGES).map(async ({ ref, number }) => {
      try {
        const snapshot = await text.textOf(ref);
        const fragment = passageFragment(
          snapshot.text,
          textOffsetsOnPage(snapshot, range, ref),
        );
        return fragment ? [{ page: number, fragment }] : [];
      } catch {
        return [];
      }
    }),
  );
  return found.flat();
}

/**
 * The same for a text mark, from the first character under its lines to the
 * last; undefined where `readPassages` would leave a page out.
 */
export async function readLinesPassage(
  text: {
    textOf(page: PageRef): Promise<PageTextSnapshot>;
    layoutOf(page: PageRef): Promise<TextLayout>;
  },
  page: PageRef,
  lines: readonly PageRect[],
): Promise<TextFragmentQuery | undefined> {
  try {
    const range = linesRange(await text.layoutOf(page), page, lines);
    if (!range) {
      return undefined;
    }
    const snapshot = await text.textOf(page);
    return passageFragment(
      snapshot.text,
      textOffsetsOnPage(snapshot, range, page),
    );
  } catch {
    return undefined;
  }
}

/** The characters under a mark's lines, from the first to the last. */
export function linesRange(
  layout: TextLayout,
  page: PageRef,
  lines: readonly PageRect[],
): TextRange | undefined {
  const bounds = charBounds(layout);
  const runs = lines.flatMap((line) => regionRuns(bounds, line));
  if (runs.length === 0) {
    return undefined;
  }
  return {
    start: { page, index: Math.min(...runs.map((run) => run.charIndex)) },
    end: {
      page,
      index: Math.max(...runs.map((run) => run.charIndex + run.charCount)),
    },
  };
}

/**
 * The selection's characters on a page, or undefined when they cannot be
 * told: the ends' pages are selected from or up to the end character, a page
 * between them whole.
 */
export async function textOffsetRange(
  text: { textOf(page: PageRef): Promise<PageTextSnapshot> } | null,
  range: TextRange,
  page: PageRef,
): Promise<{ start: number; end: number } | undefined> {
  const ends = range.end.page.objectNumber === page.objectNumber;
  const start =
    range.start.page.objectNumber === page.objectNumber ? range.start.index : 0;
  if (ends) {
    return { start, end: range.end.index };
  }
  const count = await text?.textOf(page).then(
    (snapshot) => snapshot.charCount,
    () => undefined,
  );
  return count === undefined ? undefined : { start, end: count };
}

/**
 * The selection's part of a page, as offsets into the page's text. The
 * selection is a range of characters in document order, so a page between
 * its two ends is selected whole, and the ends' pages from or up to the end
 * character. (A page's characters are not its text's: `charMap` joins them.)
 */
function textOffsetsOnPage(
  snapshot: PageTextSnapshot,
  range: TextRange,
  page: PageRef,
): { start: number; end: number } {
  const starts = range.start.page.objectNumber === page.objectNumber;
  const ends = range.end.page.objectNumber === page.objectNumber;
  return {
    start: boundaryTextOffset(snapshot, starts ? range.start.index : 0),
    end: boundaryTextOffset(
      snapshot,
      ends ? range.end.index : snapshot.charCount,
    ),
  };
}
