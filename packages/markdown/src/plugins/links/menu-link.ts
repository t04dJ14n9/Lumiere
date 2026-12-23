import { ViewPlugin, type EditorView } from "@codemirror/view";
import type { Context } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../commands/api";
import { contributionId } from "../../shared/setting-schema";
import { parseMarkdown } from "../../markdown/dialect";
import { caretLinkAt } from "./caret-link";
import { clickedLink, isWikiLink, type OpenLink } from "./clicks";
import type { LinkPlace } from "./api";

/** The link a context menu opened on, and the embedded note that holds it. */
export interface MenuLink {
  href: string;
  wiki: boolean;
  source?: string;
}

const MENU_COMMANDS: readonly { command: string; place: LinkPlace }[] = [
  { command: "editor:follow-menu-link", place: {} },
  { command: "editor:open-menu-link-in-new-leaf", place: { tab: true } },
  { command: "editor:open-menu-link-in-new-split", place: { side: true } },
];

/**
 * The note menu's link items. They follow the link under the pointer, not the
 * one at the caret: a right click on a rendered link need not move the caret.
 * The context key goes on the scroller, which VS Code merges with the editor
 * element's stamp (editor/menu-context.ts).
 */
export function registerMenuLink(ctx: Context, open: OpenLink): void {
  const view = ctx.editor.view;
  let target: MenuLink | undefined;
  const record = (event: MouseEvent) => {
    target = menuLink(view, event);
    view.scrollDOM.setAttribute(
      "data-vscode-context",
      JSON.stringify({ [contributionId("onLink")]: target !== undefined }),
    );
  };
  ctx.effect(() =>
    ctx.editor.extend(
      ViewPlugin.define(() => {
        // Capture: before VS Code's window listener reads the context.
        view.dom.addEventListener("contextmenu", record, true);
        return {
          destroy() {
            view.dom.removeEventListener("contextmenu", record, true);
            view.scrollDOM.removeAttribute("data-vscode-context");
          },
        };
      }),
    ),
  );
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
}

/**
 * The link under the pointer: a rendered or revealed one by its element, else
 * (Source mode, which marks none) the one the parser finds in the text there.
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
  };
}

function sourceLink(
  view: EditorView,
  { target, clientX, clientY }: MouseEvent,
): MenuLink | undefined {
  if (!(target instanceof Element) || !target.closest(".cm-line")) {
    return undefined;
  }
  const at = view.posAtCoords({ x: clientX, y: clientY });
  const box = at === null ? null : view.coordsAtPos(at);
  // Past a line's end the nearest position is still the line's last one.
  if (!box || Math.abs(box.left - clientX) > view.defaultCharacterWidth) {
    return undefined;
  }
  const { state } = view;
  return caretLinkAt(
    state.doc.toString(),
    at!,
    undefined,
    parseMarkdown(state.doc),
  );
}
