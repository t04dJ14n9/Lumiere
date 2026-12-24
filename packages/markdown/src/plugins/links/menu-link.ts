import type { EditorState } from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import type { Context } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../commands/api";
import { contributionId } from "../../shared/setting-schema";
import { externalScheme } from "../../shared/link-policy";
import { WITHOUT_CARET_ITEMS } from "../../shared/menu-context";
import { splitMarkdownDestination } from "../../shared/vault-path";
import { parseMarkdown } from "../../markdown/dialect";
import { bareUrlTarget } from "../../markdown/link-class";
import { menuSelection } from "../../webview/ui/menu-selection";
import { sourceLinkAt, type SourceLink } from "./link-source-at";
import { clickedLink, isWikiLink, type OpenLink } from "./clicks";
import { copyLink, editLink } from "./link-actions";
import { isUnresolved, type LinkPlace } from "./api";
import { protocol } from "./protocol";
import { namesNote } from "./target";

/** The link a context menu opened on, and the embedded note that holds it. */
export interface MenuLink {
  href: string;
  wiki: boolean;
  source?: string;
  /** Drawn dimmed, as a link to nothing is. */
  isDrawnMissing?: true;
  /** A position in it, when it is written in the note itself. */
  at?: number;
  /** The text it shows, when it is drawn in a callout. */
  calloutText?: string;
}

/**
 * `missing`: a click, or Create This Note, makes the note. `missingFile`: a
 * dimmed link that nothing is made for.
 */
export type LinkKind = "internal" | "external" | "missing" | "missingFile";

/** The right-clicked link as the menu's commands read it. */
interface MenuTarget extends MenuLink {
  kind: LinkKind;
  /** How the note writes it; absent for a link drawn from another source. */
  written?: SourceLink;
  /** The note's text `written` was read from: its positions hold for that. */
  doc: EditorState["doc"];
}

const MENU_COMMANDS: readonly {
  command: string;
  place: LinkPlace & { create?: true };
}[] = [
  { command: "editor:follow-menu-link", place: {} },
  // A link to a missing note has this instead of Follow Link.
  { command: "editor:create-menu-link", place: { create: true } },
  { command: "editor:open-menu-link-in-new-leaf", place: { tab: true } },
  { command: "editor:open-menu-link-in-new-split", place: { side: true } },
];

/**
 * The note menu's link items. They follow the link under the pointer, not the
 * one at the caret: a right click on a rendered link need not move the caret.
 * The context keys go on the scroller, which VS Code merges with the editor
 * element's stamp (editor/menu-context.ts).
 */
export function registerMenuLink(ctx: Context, open: OpenLink): void {
  let target: MenuTarget | undefined;
  recordMenuTarget(ctx, (found) => {
    target = found;
  });
  for (const { command, place } of MENU_COMMANDS) {
    ctx.effect(() =>
      ctx.commands.register(command, async () =>
        target
          ? open(target.href, target.wiki, {
              ...place,
              ...(target.source === undefined ? {} : { source: target.source }),
            })
          : false,
      ),
    );
  }
  ctx.effect(() =>
    ctx.commands.register("editor:edit-menu-link", () => {
      const view = ctx.editor.view;
      // An edit since the menu opened would leave its positions stale.
      if (!target?.written || target.doc !== view.state.doc) {
        return false;
      }
      return editLink(view, target.written);
    }),
  );
  ctx.effect(() =>
    ctx.commands.register("editor:copy-menu-link-text", async () => {
      const text = target?.calloutText;
      return text === undefined
        ? false
        : ctx.rpc.call(protocol, "copyText", { text });
    }),
  );
  for (const command of ["editor:copy-menu-link", "editor:copy-menu-url"]) {
    ctx.effect(() =>
      ctx.commands.register(command, async () =>
        target ? copyMenuTarget(ctx, target) : false,
      ),
    );
  }
}

function copyMenuTarget(ctx: Context, target: MenuTarget): Promise<boolean> {
  const external = target.kind === "external";
  // A drawn link's href may be re-encoded: the note's own is what to copy.
  const href = (external && target.written?.href) || target.href;
  return copyLink(ctx, { ...target, href, external });
}

/** Read the link each context menu opens on, and stamp what it offers. */
function recordMenuTarget(
  ctx: Context,
  record: (target: MenuTarget | undefined) => void,
): void {
  const view = ctx.editor.view;
  const openMenu = (event: MouseEvent) => {
    const found = menuTarget(view, event);
    const context = linkMenuContext(
      found && {
        kind: found.kind,
        canEdit: found.written !== undefined && !view.state.readOnly,
        isInCallout: found.calloutText !== undefined,
      },
      {
        hasSelection: view.plugin(menuSelection)!.hasReaderSelection,
        isSourceMode: ctx.editor.mode === "source",
      },
    );
    record(found);
    view.scrollDOM.setAttribute("data-vscode-context", JSON.stringify(context));
  };
  ctx.effect(() =>
    ctx.editor.extend([
      menuSelection,
      ViewPlugin.define(() => {
        // Capture: before VS Code's window listener reads the context.
        view.dom.addEventListener("contextmenu", openMenu, true);
        return {
          destroy() {
            view.dom.removeEventListener("contextmenu", openMenu, true);
            view.scrollDOM.removeAttribute("data-vscode-context");
          },
        };
      }),
    ]),
  );
}

function menuTarget(
  view: EditorView,
  event: MouseEvent,
): MenuTarget | undefined {
  const link = menuLink(view, event);
  if (!link) {
    return undefined;
  }
  const { doc } = view.state;
  const written =
    link.at === undefined
      ? undefined
      : sourceLinkAt(doc.toString(), link.at, undefined, parseMarkdown(doc));
  return {
    ...link,
    kind: linkMenuKind(view.state, link),
    ...(written ? { written } : {}),
    doc,
  };
}

/**
 * Whether a link leaves the vault, names a note a click on it would create, or
 * neither.
 */
export function linkMenuKind(state: EditorState, link: MenuLink): LinkKind {
  const { href, wiki } = link;
  if (!wiki && externalScheme(href) !== undefined) {
    return "external";
  }
  const isMissing =
    link.isDrawnMissing ||
    // An embedded note's own links are unresolved by its set, not this one.
    (link.source === undefined && isUnresolved(state, href, wiki));
  if (!isMissing) {
    return "internal";
  }
  // As the host decides it: any wikilink creates a note (`gone.png.md`), a
  // Markdown link only when it names one.
  return wiki || namesNote(splitMarkdownDestination(href).path)
    ? "missing"
    : "missingFile";
}

/**
 * The menu's context keys for a link. As in Obsidian, a link to a file with
 * nothing selected has no Cut, Copy, Paste or Insert in Live Preview.
 */
export function linkMenuContext(
  link: { kind: LinkKind; canEdit: boolean; isInCallout?: boolean } | undefined,
  at: { hasSelection: boolean; isSourceMode: boolean },
): Record<string, unknown> {
  if (!link) {
    return { [contributionId("onLink")]: false };
  }
  const isBare =
    link.kind !== "external" && !at.hasSelection && !at.isSourceMode;
  return {
    [contributionId("onLink")]: true,
    [contributionId("linkKind")]: link.kind,
    [contributionId("canEditLink")]: link.canEdit,
    // With text selected, VS Code's own Copy takes it.
    ...(link.isInCallout
      ? { [contributionId("onCalloutLink")]: !at.hasSelection }
      : {}),
    ...(isBare ? WITHOUT_CARET_ITEMS : {}),
  };
}

/** Whether an element shows the note's own text, not a widget drawn over it. */
function isNoteText(view: EditorView, element: Element): boolean {
  const widget = element.closest('[contenteditable="false"]');
  return (
    element.closest(".cm-line") !== null &&
    element.closest("[data-note-source]") === null &&
    (widget === null || !view.contentDOM.contains(widget))
  );
}

/**
 * The link under the pointer: a rendered or revealed one by its element, else
 * (Source mode and a shown embed, which mark none) the one the parser finds in
 * the text there.
 */
export function menuLink(
  view: EditorView,
  event: MouseEvent,
): MenuLink | undefined {
  const link = clickedLink(event);
  if (!link) {
    return sourceLink(view, event);
  }
  const href = link.getAttribute("href") ?? link.dataset["href"];
  if (!href || link.closest(".footnote-ref, .footnote-backref")) {
    return undefined;
  }
  const source =
    link.closest<HTMLElement>("[data-note-source]")?.dataset["noteSource"];
  return {
    href,
    wiki: isWikiLink(link),
    ...(source === undefined ? {} : { source }),
    ...(link.classList.contains("is-unresolved")
      ? { isDrawnMissing: true }
      : {}),
    ...(isNoteText(view, link) ? { at: view.posAtDOM(link) } : {}),
    ...(link.closest(".hybrid-callout")
      ? { calloutText: link.textContent ?? "" }
      : {}),
  };
}

function sourceLink(
  view: EditorView,
  { target, clientX, clientY }: MouseEvent,
): MenuLink | undefined {
  if (!(target instanceof Element) || !isNoteText(view, target)) {
    return undefined;
  }
  const at = view.posAtCoords({ x: clientX, y: clientY });
  const box = at === null ? null : view.coordsAtPos(at);
  // Past a line's end the nearest position is still the line's last one.
  if (!box || Math.abs(box.left - clientX) > view.defaultCharacterWidth) {
    return undefined;
  }
  const { doc } = view.state;
  const link = sourceLinkAt(doc.toString(), at!, undefined, parseMarkdown(doc));
  if (!link) {
    return undefined;
  }
  // An address written as text (`www.…`, `a@b.c`) names no scheme of its own.
  const href = link.external ? bareUrlTarget(link.href) : link.href;
  return { href, wiki: link.wiki, at: at! };
}
