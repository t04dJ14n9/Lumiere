/**
 * The text that Copy Link for Notes puts on the clipboard: the selection
 * quoted with `> `, a blank line, then a Markdown link to each selected page,
 * and a newline. Pasted into a note, the quote is followed by a link that
 * opens the PDF at the page (Obsidian's "Copy as quote" orders it the same
 * way). For example:
 *
 *     > Scaled dot-product attention
 *
 *     [p. 3](/papers/attention.pdf#page=3:~:text=Scaled%20dot%2Dproduct%20attention)
 *
 * The path is the PDF's path in its workspace folder behind a leading `/`,
 * which VSCodian's Markdown resolves from the vault root. Several pages are
 * several links on the one line (`[p. 4](…), [p. 5](…)`). A region adds
 * `&viewrect=…` when `regionsEnabled` is true, as the agent text does, unless
 * its link names a passage.
 *
 * A text selection's (or text mark's) link also names its passage, so a click on it opens the
 * PDF at the passage (scrolled to and flashed) and the PDF can paint it where
 * the note links to it (the backlink overlay): the WICG text directive right
 * after the page, `#page=4:~:text=…` (one `#`). Each page's link has its own
 * page's passage (`note-link-passage.ts` works out how much of it a link
 * carries); a page the viewer could not read, or whose passage cannot be told
 * from another, is the page alone. The quote above the links stays.
 */
import { blockquote } from "@workshop/agents/handoff";
import { boundingRect, toViewRect, type ViewRect } from "./geometry";
import type { PdfSource } from "./agent-text";
import {
  namesPassages,
  selectedPages,
  type PagePassage,
  type PdfSelection,
} from "./selection";
import { formatPdfDeepLink } from "./text-fragment";
import type { TextFragmentQuery } from "./pdf-backlink-resolve";

/** `[p. 4](/papers/attention.pdf#page=4)`: the page a selection or the reading page is on. */
function pageLink(
  source: PdfSource,
  page: number,
  at: { viewRect?: ViewRect; passage?: TextFragmentQuery } = {},
): string {
  const { viewRect, passage } = at;
  const destination = formatPdfDeepLink(`/${source.path}`, {
    page,
    ...(viewRect ? { viewRect } : {}),
    ...(passage ? { text: passage } : {}),
  });
  return `[p. ${page}](${destination})`;
}

/** Copy Link for Notes with nothing selected: the reading page's link. */
export function pageLinkText(source: PdfSource, page: number): string {
  return `${pageLink(source, page)}\n`;
}

/**
 * `source.path` is relative to the PDF's workspace folder, with no leading
 * `/`; the caller has already refused a PDF outside every folder, which no
 * note could open.
 */
export function noteLinkText(
  selection: PdfSelection,
  source: PdfSource,
  options: { regionsEnabled?: boolean; passages?: readonly PagePassage[] } = {},
): string {
  const showRegion = selection.kind === "region" && options.regionsEnabled;
  const passages = namesPassages(selection) ? (options.passages ?? []) : [];
  const links = selectedPages(selection)
    .map(({ page, rects }) => {
      const named = passageOf(passages, page);
      // A passage says where better than the box around it.
      return pageLink(source, page, {
        ...(showRegion && !named.passage
          ? { viewRect: toViewRect(boundingRect(rects)) }
          : {}),
        ...named,
      });
    })
    .join(", ");
  const quote = selection.text?.trim() ?? "";
  if (!quote) {
    return `${links}\n`;
  }
  return `${blockquote(quote)}\n\n${links}\n`;
}

function passageOf(
  passages: readonly PagePassage[],
  page: number,
): { passage?: TextFragmentQuery } {
  const found = passages.find((candidate) => candidate.page === page);
  return found ? { passage: found.fragment } : {};
}
