/**
 * The viewer's answer to `noteText` (Copy Link for Notes, Add Quote to Note):
 * what is selected, as the page wraps it, and how each page's part of it is
 * named, composed by `shared/note-link-text.ts`.
 */
import type { PageRef } from "@embedpdf/engine";
import type { Annotation, TextLayout } from "@embedpdf/engine-core/public";
import type {
  SelectionCapability,
  TextRange,
} from "@embedpdf/plugin-selection/contract";
import type { PageRect } from "../shared/geometry";
import {
  noteLinkText,
  pageLinkText,
  pdfRect,
  type PageNumbers,
} from "../shared/note-link-text";
import type { NoteTextRequest } from "../shared/note-text-messages";
import { quoteBoxes, readBoxesText } from "../shared/region-reader";
import { regionRuns } from "../shared/region-text";
import { charBounds } from "../shared/text-boxes";
import {
  MAX_PASSAGE_PAGES,
  selectedPages,
  type PagePassage,
  type PdfSelection,
  type RegionSelection,
} from "../shared/selection";
import { regionPage } from "./region-details";
import {
  linesRange,
  readLinesPassage,
  readPassages,
  textOffsetRange,
  type SelectedPageRef,
} from "./selection-passages";
import type { TextAccess } from "./text-access";
import type { selectionNumbers } from "./text-items";

/** The `selection=` numbers may need PDF.js loaded: a copy does not wait longer. */
const NUMBERS_TIMEOUT_MS = 1_000;

/** A page's part of the selection, in its characters. */
interface PageRange {
  page: number;
  ref: PageRef;
  range: { start: number; end: number };
}

export interface NoteSelected {
  /** Its `text` is as the page wraps it. */
  selection: PdfSelection;
  passages: PagePassage[];
  ranges: PageRange[];
}

export interface NoteTextTools {
  numbers: typeof selectionNumbers;
  /** A page's crop box, which `rect=` is measured in. */
  cropOf(page: number): { left: number; top: number } | undefined;
  regionsEnabled: boolean;
}

export async function composeNoteText(
  request: NoteTextRequest,
  selected: NoteSelected | undefined,
  tools: NoteTextTools,
): Promise<string | undefined> {
  const { path, format, color, page } = request;
  if (!selected) {
    return page === undefined ? undefined : pageLinkText({ path }, page);
  }
  const { selection, passages, ranges } = selected;
  const rect =
    selection.kind === "region" && !selection.mark
      ? cropRect(selection, tools)
      : undefined;
  return noteLinkText(
    selection,
    { path },
    {
      format,
      color,
      passages,
      numbers: await pageNumbers(ranges, tools.numbers),
      regionsEnabled: tools.regionsEnabled,
      ...(rect ? { rect } : {}),
    },
  );
}

function cropRect(region: RegionSelection, tools: NoteTextTools) {
  const crop = tools.cropOf(selectedPages(region)[0]!.page);
  return crop && pdfRect(crop, region.rect);
}

/** The pages whose numbers can be told in time. */
async function pageNumbers(
  ranges: readonly PageRange[],
  numbers: NoteTextTools["numbers"],
): Promise<PageNumbers[]> {
  const found: PageNumbers[] = [];
  const all = Promise.all(
    ranges.map(async ({ page, ref, range }) => {
      const selection = await numbers(ref, range).catch(() => undefined);
      if (selection) {
        found.push({ page, selection });
      }
    }),
  );
  await Promise.race([
    all,
    new Promise((resolve) => setTimeout(resolve, NUMBERS_TIMEOUT_MS)),
  ]);
  return found;
}

export interface NoteSources {
  selection: SelectionCapability | null | undefined;
  text: TextAccess | null;
  pageRef(page: number): PageRef | undefined;
  /** The pages the selection has line boxes on (`selection.ts`). */
  selected(): (SelectedPageRef & { rects: PageRect[] })[];
  /** The region and, for a mark, its annotation, once their text is read. */
  region(): Promise<{ region?: RegionSelection; mark?: Annotation }>;
}

/** What is selected now; undefined for nothing. */
export async function readNoteSelection(
  sources: NoteSources,
): Promise<NoteSelected | undefined> {
  if (sources.selection?.hasSelection()) {
    return readSelectedText(sources, sources.selection);
  }
  const { region, mark } = await sources.region();
  if (!region) {
    return undefined;
  }
  const plain = { selection: region, passages: [], ranges: [] };
  return region.mark && mark ? readMark(sources, region, mark, plain) : plain;
}

async function readSelectedText(
  sources: NoteSources,
  capability: SelectionCapability,
): Promise<NoteSelected | undefined> {
  const range = capability.getRange();
  const refs = sources.selected();
  if (!range || refs.length === 0) {
    return undefined;
  }
  const pages = refs.map(({ number, rects }) => ({ page: number, rects }));
  const access = sources.text;
  // A PDF that forbids copying has no text: its pages' links are all there is.
  const [lines, passages, ranges] = await Promise.all([
    capability.readText().catch(() => ""),
    access ? readPassages(access, range, refs) : [],
    Promise.all(
      refs.slice(0, MAX_PASSAGE_PAGES).map(async ({ ref, number }) => {
        const chars = await textOffsetRange(access, range, ref);
        return chars ? [{ page: number, ref, range: chars }] : [];
      }),
    ),
  ]);
  return {
    selection: { kind: "text", text: lines, pages },
    passages,
    ranges: ranges.flat(),
  };
}

async function readMark(
  sources: NoteSources,
  region: RegionSelection,
  mark: Annotation,
  plain: NoteSelected,
): Promise<NoteSelected> {
  const ref = sources.pageRef(region.page);
  const lines = quoteBoxes(mark);
  const access = sources.text;
  if (!ref || !access || lines.length === 0) {
    return plain;
  }
  const [{ text, range }, passage] = await Promise.all([
    readMarked(access, ref, lines),
    readLinesPassage(access, ref, lines),
  ]);
  return {
    selection: { ...region, ...(text ? { text } : {}) },
    passages: passage ? [{ page: region.page, fragment: passage }] : [],
    ranges: range
      ? [
          {
            page: region.page,
            ref,
            range: { start: range.start.index, end: range.end.index },
          },
        ]
      : [],
  };
}

/**
 * A mark's text and characters. Its lines are read as one range, for only
 * then does the engine give a word cut at a line's end whole. Boxes that skip
 * characters between them (down a table's column) are read box by box, a line
 * each, so that `joinLines` sees where they wrap.
 */
async function readMarked(
  access: TextAccess,
  ref: PageRef,
  lines: PageRect[],
): Promise<{ text: string; range?: TextRange | undefined }> {
  try {
    const layout = await access.layoutOf(ref);
    const range = linesRange(layout, ref, lines);
    if (!range) {
      return { text: "" };
    }
    const { index: start } = range.start;
    const count = range.end.index - start;
    const text = coversRange(layout, lines, range)
      ? await access.slice(ref, { start, count })
      : await readBoxesText(regionPage(access, ref), lines, "\n");
    return { text, range };
  } catch {
    // The PDF forbids copying, or the page is gone.
    return { text: "" };
  }
}

/** Whether every drawn character of `range` is under one of the boxes. */
function coversRange(
  layout: TextLayout,
  lines: readonly PageRect[],
  { start, end }: TextRange,
): boolean {
  const bounds = charBounds(layout);
  const covered = new Set<number>();
  for (const run of lines.flatMap((line) => regionRuns(bounds, line))) {
    for (let i = 0; i < run.charCount; i++) {
      covered.add(run.charIndex + i);
    }
  }
  return bounds
    .slice(start.index, end.index)
    .every((box, i) => !box || covered.has(start.index + i));
}
