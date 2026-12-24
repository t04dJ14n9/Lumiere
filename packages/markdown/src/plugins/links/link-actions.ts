import type { EditorView } from "@codemirror/view";
import type { Context } from "@workshop/core";
import type {} from "../editor/api";
import type { SourceLink } from "./link-source-at";
import { protocol } from "./protocol";

/** Show a link's source and select the part to edit, the caret at its end. */
export function editLink(view: EditorView, link: SourceLink): boolean {
  if (view.state.readOnly) {
    return false;
  }
  view.focus();
  view.dispatch({
    selection: { anchor: link.select.from, head: link.select.to },
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

/** Copy Link, or for an external link Copy URL, its address not normalised. */
export function copyLink(
  ctx: Context,
  link: {
    href: string;
    wiki: boolean;
    external: boolean;
    source?: string;
  },
): Promise<boolean> {
  return ctx.rpc.call(protocol, "copy", {
    href: link.href,
    wiki: link.wiki,
    external: link.external,
    ...(link.source === undefined ? {} : { source: link.source }),
  });
}
