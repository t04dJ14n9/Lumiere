/**
 * The text that Copy Link for Agent puts on the clipboard: an `@` locator
 * per selected page, a blank line, the selection quoted with `> `, then a
 * newline, the way a selection reads in an agent chat. For example:
 *
 *     @papers/attention.pdf#page=3
 *
 *     > Scaled dot-product attention
 *
 * The locator is `@path#page=N`, or `@path#page=N&viewrect=…` for a region
 * when `regionsEnabled` is true. The quote already carries the words, so
 * the locator has no `:~:text=`. A selection too long to quote is copied as
 * its locators alone, and a text one's then names its passage
 * (`copiedAgentText`). Never PDF++ `selection=`, never RFC `search=`. No
 * Source: prefix, no file hash, no cite instruction, no region image path
 * (chat attachment / MCP can attach a snapshot separately).
 */
import { isShortEnoughToQuote } from "@workshop/agents/handoff";
import { boundingRect, toViewRect, type ViewRect } from "./geometry";
import {
  selectedPages,
  type PagePassage,
  type PdfSelection,
} from "./selection";
import { formatPdfDeepLink } from "./text-fragment";
import type { TextFragmentQuery } from "./pdf-backlink-resolve";

export interface PdfSource {
  /** Workspace-relative path, or an absolute path for files outside it. */
  path: string;
}

/**
 * Quote every line with `> `, matching packages/agents note handoff. Copy
 * Link for Notes quotes the same way (`note-link-text.ts`).
 */
export function blockquote(text: string): string {
  const lines = text.replace(/\r\n?/gu, "\n").replace(/\n+$/u, "").split("\n");
  return lines.map((line) => (line ? `> ${line}` : ">")).join("\n");
}

/** `@path#page=N`: the page a selection or the reading page is on. */
function pageReference(
  source: PdfSource,
  page: number,
  at: { viewRect?: ViewRect; text?: TextFragmentQuery } = {},
): string {
  return `@${formatPdfDeepLink(source.path, { page, ...at })}`;
}

/** Copy Link for Agent with nothing selected: the reading page's locator. */
export function pageReferenceText(source: PdfSource, page: number): string {
  return `${pageReference(source, page)}\n`;
}

/** One locator per selected page: its passage where given, else a region's box. */
function locators(
  selection: PdfSelection,
  source: PdfSource,
  options: { regionsEnabled?: boolean; passages?: readonly PagePassage[] },
): string {
  const showRegion = selection.kind === "region" && options.regionsEnabled;
  return selectedPages(selection)
    .map(({ page, rects }) => {
      const text = options.passages?.find(
        (passage) => passage.page === page,
      )?.fragment;
      // A passage says where better than the box around it.
      if (text) {
        return pageReference(source, page, { text });
      }
      return pageReference(
        source,
        page,
        showRegion ? { viewRect: toViewRect(boundingRect(rects)) } : {},
      );
    })
    .join("\n");
}

/** The locators and the whole quote: what an agent that asks for the selection gets. */
export function agentText(
  selection: PdfSelection,
  source: PdfSource,
  options: { regionsEnabled?: boolean } = {},
): string {
  const { regionsEnabled = false } = options;
  // Never a passage here: the quote below carries the words.
  const references = locators(selection, source, { regionsEnabled });
  const quote = selection.text?.trim() ?? "";
  if (!quote) {
    return `${references}\n`;
  }
  return `${references}\n\n${blockquote(quote)}\n`;
}

/**
 * What Copy Link for Agents copies: `agentText`, or for a long selection the
 * locators alone. With no quote to say which passage was meant, a page's
 * locator names it, as a Copy Link for Notes link does (`passages`).
 */
export function copiedAgentText(
  selection: PdfSelection,
  source: PdfSource,
  options: {
    regionsEnabled?: boolean;
    passages?: readonly PagePassage[];
  } = {},
): string {
  if (isShortEnoughToQuote(selection.text?.trim() ?? "")) {
    return agentText(selection, source, options);
  }
  return `${locators(selection, source, options)}\n`;
}
