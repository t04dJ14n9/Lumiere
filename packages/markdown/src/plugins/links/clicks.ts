import type { EditorView } from "@codemirror/view";
import { selectRenderedSource } from "../../webview/ui/source-selection";

/** Where a link opens (beside, or in a tab of its own), and the note it is in. */
export interface OpenOptions {
  side?: boolean;
  tab?: boolean;
  source?: string;
  /** Create This Note (see the protocol's `create`). */
  create?: boolean;
}

export type OpenLink = (
  href: string,
  wiki: boolean,
  options?: OpenOptions,
) => Promise<boolean>;

/**
 * Clicks on rendered links (BH-020 + Alt-edit):
 * plain click does not follow — CodeMirror places the caret so the link source
 * reveals; Ctrl/Cmd-click opens a new tab and Ctrl/Cmd+Alt-click opens beside,
 * as in Obsidian (owner decision, 2026-11-21); a middle click opens a new tab,
 * as in Obsidian; Alt alone places a single caret to edit the link source (no
 * multi-cursor); Shift-click extends the selection without following. The
 * Mod-press is the link's, so the caret stays put while the link opens.
 */
export function linkClickHandlers(
  view: EditorView,
  open: OpenLink,
  report: (error: unknown) => void,
) {
  const follow = (link: HTMLElement, event: MouseEvent) =>
    void followClickedLink(open, link, event).catch(report);
  return {
    mousedown(event: MouseEvent) {
      const link = clickedLink(event);
      // Obsidian follows a middle click on its press, into a new tab.
      if (event.button === 1 && link) {
        event.preventDefault();
        event.stopPropagation();
        follow(link, event);
        return true;
      }
      const isNoteLink =
        link?.hasAttribute("data-href") || isHtmlObjectLink(link);
      if (event.button !== 0 || !link || !isNoteLink) {
        return false;
      }
      // Alt alone on a rendered link: Obsidian places one caret to edit.
      // Without this, EditorView.clickAddsSelectionRange adds a second caret
      // and the next keys insert at both the old caret and the link.
      if (isAltEditLinkClick(event, link)) {
        event.preventDefault();
        event.stopPropagation();
        placeCaretToEditLink(view, link, event);
        return true;
      }
      // BH-020: only Mod-click follows; preventDefault so CM does not also move.
      if (allowsLinkClick(event, link)) {
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
      return false;
    },
    click(event: MouseEvent) {
      const link = clickedLink(event);
      if (!link) {
        return false;
      }
      // Always stop <a href> navigation; only Mod follows through `open`.
      event.preventDefault();
      if (isAltEditLinkClick(event, link)) {
        return true;
      }
      // A click that ends a text selection over the link only selects.
      if (allowsLinkClick(event, link) && !selectionTouches(view, link)) {
        follow(link, event);
      }
      return true;
    },
    /** A middle click's release must not open an `<a href>` in a browser tab. */
    auxclick(event: MouseEvent) {
      if (event.button === 1 && clickedLink(event)) {
        event.preventDefault();
      }
    },
  };
}

/** Whether a text selection (not a caret) starts or ends in the link. */
function selectionTouches(view: EditorView, link: HTMLElement): boolean {
  const selection = view.dom.ownerDocument.getSelection();
  return (
    !!selection &&
    !selection.isCollapsed &&
    (link.contains(selection.anchorNode) || link.contains(selection.focusNode))
  );
}

/** Open the clicked link at the place the click names. */
async function followClickedLink(
  open: OpenLink,
  link: HTMLElement,
  event: MouseEvent,
): Promise<boolean> {
  const href = link.getAttribute("href") ?? link.dataset.href;
  if (!href) {
    return false;
  }
  const source =
    link.closest<HTMLElement>("[data-note-source]")?.dataset.noteSource;
  return open(href, isWikiLink(link), {
    ...placeOfClick(event),
    ...(source === undefined ? {} : { source }),
  });
}

/**
 * Whether Alt alone on a rendered LP link should place a single edit caret
 * instead of opening the link or adding a CodeMirror multi-cursor.
 */
export function isAltEditLinkClick(
  event: Pick<
    MouseEvent,
    "altKey" | "metaKey" | "ctrlKey" | "shiftKey" | "button"
  >,
  link: LinkElement & { classList: { contains(name: string): boolean } },
): boolean {
  return (
    event.button === 0 &&
    event.altKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    (link.classList.contains("md-link-rendered") || isHtmlObjectLink(link))
  );
}

function placeCaretToEditLink(
  view: EditorView,
  link: HTMLElement,
  event: MouseEvent,
): void {
  const object = link.closest<HTMLElement>(".md-html-object");
  const at = object
    ? drawnLinkPosition(view, object, link)
    : clickedPosition(view, link, event);
  selectRenderedSource(view, { from: at, to: at }, { settled: true });
}

function clickedPosition(
  view: EditorView,
  link: HTMLElement,
  event: MouseEvent,
): number {
  const coords = view.posAtCoords({ x: event.clientX, y: event.clientY });
  return Math.max(
    0,
    Math.min(
      view.state.doc.length,
      coords ?? view.posAtDOM(link, Math.floor(link.childNodes.length / 2)),
    ),
  );
}

/**
 * Where the text of a link written as a tag starts in the note: the drawn
 * element has no positions inside it, only its source.
 */
function drawnLinkPosition(
  view: EditorView,
  object: HTMLElement,
  link: HTMLElement,
): number {
  const start = view.posAtDOM(object);
  const nth = [...object.querySelectorAll("a")].indexOf(
    link as HTMLAnchorElement,
  );
  return start + insideLinkTag(view.state.sliceDoc(start), nth);
}

/** The offset just after the `nth` opening `<a>` tag of `source`, or 0. */
export function insideLinkTag(source: string, nth: number): number {
  const tags = source.matchAll(/<a(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>/giu);
  let seen = 0;
  for (const tag of tags) {
    if (seen === nth) {
      return tag.index + tag[0].length;
    }
    seen += 1;
  }
  return 0;
}

export function isWikiLink(link: HTMLElement): boolean {
  const { wiki } = link.dataset;
  return wiki ? wiki === "true" : link.classList.contains("internal-link");
}

/**
 * Where a click follows a link, as Obsidian 1.15.0's Live Preview places it
 * (`Keymap.isModEvent`): Ctrl/Cmd opens a new tab, Ctrl/Cmd+Alt the side, a
 * middle click a new tab. Obsidian's Ctrl/Cmd+Alt+Shift, a new window, opens
 * the side here: VSCodian opens no windows. A plain click on a rendered HTML
 * link (table cells, callouts, embeds) follows here.
 */
export function placeOfClick(
  event: Pick<MouseEvent, "metaKey" | "ctrlKey" | "altKey" | "button">,
): { side: boolean; tab: boolean } {
  if (event.button === 1) {
    return { side: false, tab: true };
  }
  const mod = event.metaKey || event.ctrlKey;
  return { side: mod && event.altKey, tab: mod && !event.altKey };
}

const LINK = "a, [data-href]";

export function clickedLink(event: MouseEvent): HTMLElement | null {
  if (!(event.target instanceof Element)) {
    return null;
  }
  const line = event.target.closest(".cm-line");
  return (
    event.target.closest<HTMLElement>(LINK) ??
    (line ? linkUnder(line, event.clientX, event.clientY) : null)
  );
}

/**
 * The link whose box holds the point. Chromium hit-tests the last pixel or
 * so of an inline link's text as its line, so a click there names the line.
 */
function linkUnder(line: Element, x: number, y: number): HTMLElement | null {
  for (const link of line.querySelectorAll<HTMLElement>(LINK)) {
    if ([...link.getClientRects()].some((box) => holds(box, x, y))) {
      return link;
    }
  }
  return null;
}

/** Whether a box holds a point: its left and top edges in, right and bottom out. */
export function holds(
  box: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
  x: number,
  y: number,
): boolean {
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

/** An `<a>` of an element Live Preview draws in a line of the note. */
function isHtmlObjectLink(link: LinkElement | null | undefined): boolean {
  return Boolean(link?.closest?.(".md-html-object"));
}

type LinkElement = { tagName?: string; closest?(selector: string): unknown };

/**
 * Follow when Ctrl (Linux) or Cmd (macOS) is held, or on a plain click inside
 * a rendered HTML `<a>` link (table cells, callouts, note embeds, page
 * preview). One drawn in a line of the note shows its source instead, like
 * every link there, but Enter on it, a click nobody counted, follows it.
 */
export function allowsLinkClick(
  event: Pick<MouseEvent, "metaKey" | "ctrlKey"> & { detail?: number },
  link?: LinkElement,
): boolean {
  return (
    event.metaKey ||
    event.ctrlKey ||
    (link?.tagName === "A" && (event.detail === 0 || !isHtmlObjectLink(link)))
  );
}
