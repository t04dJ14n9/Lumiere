/**
 * The text that Copy Link for Notes puts on the clipboard: the selection
 * quoted with `> `, a blank line, then a Markdown link to each selected page,
 * and a newline. Pasted into a note, the quote is followed by a link that
 * opens the PDF at the page (Obsidian's "Copy as quote" orders it the same
 * way). For example:
 *
 *     > Scaled dot-product attention
 *
 *     [p. 3](/papers/attention.pdf#page=3)
 *
 * The path is the PDF's path in its workspace folder behind a leading `/`,
 * which Lumiere's Markdown resolves from the vault root. Several pages are
 * several links on the one line (`[p. 4](…), [p. 5](…)`). A region adds
 * `&viewrect=…` when `regionsEnabled` is true, as the agent text does. There
 * is no `#:~:text=`: the quote above the link carries the words.
 */
import { boundingRect, toViewRect, type ViewRect } from "./geometry";
import { blockquote, type PdfSource } from "./agent-text";
import { selectedPages, type PdfSelection } from "./selection";
import { formatPdfDeepLink } from "./text-fragment";

/** `[p. 4](/papers/attention.pdf#page=4)`: the page a selection or the reading page is on. */
function pageLink(
  source: PdfSource,
  page: number,
  viewRect?: ViewRect,
): string {
  const destination = formatPdfDeepLink(
    `/${source.path}`,
    viewRect ? { page, viewRect } : { page },
  );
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
  options: { regionsEnabled?: boolean } = {},
): string {
  const showRegion = selection.kind === "region" && options.regionsEnabled;
  const links = selectedPages(selection)
    .map(({ page, rects }) =>
      pageLink(
        source,
        page,
        showRegion ? toViewRect(boundingRect(rects)) : undefined,
      ),
    )
    .join(", ");
  const quote = selection.text?.trim() ?? "";
  if (!quote) {
    return `${links}\n`;
  }
  return `${blockquote(quote)}\n\n${links}\n`;
}
