/**
 * **Edit Tag** in a note's right-click menu (Obsidian 1.16): selects the name
 * of the tag under the pointer, without its `#`, to be typed over. An open
 * table cell is an editor of its own with the table's menu, which gets the
 * item too.
 */
import { EditorView, ViewPlugin } from "@codemirror/view";
import { findClusterBreak, type EditorState } from "@codemirror/state";
import type { Context } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../commands/api";
import { markdownTree } from "../livePreview/api";
import { validTag } from "../../markdown/tags/grammar";
import { contributionId } from "../../shared/setting-schema";
import { t } from "@workshop/l10n";

const CONTEXT_ATTRIBUTE = "data-vscode-context";

export interface TagRange {
  from: number;
  to: number;
  /** Without its `#`. */
  tag: string;
}

/** The tag the position `at` is in or touches; of two that meet, the second. */
export function tagRangeAt(
  state: EditorState,
  at: number,
): TagRange | undefined {
  let found: TagRange | undefined;
  markdownTree(state).iterate({
    from: at,
    to: at,
    enter(node) {
      if (node.name === "Tag" && node.from <= at && node.to >= at) {
        const tag = state.sliceDoc(node.from + 1, node.to);
        found = { from: node.from, to: node.to, tag };
      }
      return found === undefined ? undefined : false;
    },
  });
  return found !== undefined && validTag(found.tag) ? found : undefined;
}

/**
 * The character drawn under `x`, on the visual line at `y`. The position
 * nearest the pointer is not enough: it is a boundary, half a glyph away
 * from the middle of one, and further past a line's end.
 */
export function characterAt(
  view: EditorView,
  point: { x: number; y: number },
): number | undefined {
  const at = view.posAtCoords(point);
  if (at === null) {
    return undefined;
  }
  // The glyph under the pointer starts or ends at that boundary.
  const line = view.state.doc.lineAt(at);
  const before = line.from + findClusterBreak(line.text, at - line.from, false);
  return [at, before].find((start) => {
    const box = view.coordsForChar(start);
    return box !== null && box.left <= point.x && point.x <= box.right;
  });
}

/**
 * A position inside the tag the pointer is on, in the note's text, Live
 * Preview or Source; not in a rendered block, whose source is hidden.
 */
export function menuTag(
  view: EditorView,
  { target, clientX, clientY }: MouseEvent,
): number | undefined {
  const line = target instanceof Element && target.closest(".cm-line");
  if (!line || line.closest(".cm-content") !== view.contentDOM) {
    return undefined;
  }
  // Live Preview draws a tag as a pill, whose padding is part of it.
  const pill = target.closest(".md-tag");
  const under = pill
    ? view.posAtDOM(pill)
    : characterAt(view, { x: clientX, y: clientY });
  if (under === undefined) {
    return undefined;
  }
  // Of two tags that meet at `under` this is the one that starts there, whose
  // `#` it is; a tag that only ends there does not hold the character.
  const range = tagRangeAt(view.state, under);
  return range && under < range.to ? under : undefined;
}

/** Select the name of the tag at `at`, if it is still one. */
function selectTagName(view: EditorView, at: number): boolean {
  const range = tagRangeAt(view.state, at);
  if (!range) {
    return false;
  }
  view.dispatch({
    selection: { anchor: range.from + 1, head: range.to },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function registerEditTag(ctx: Context): void {
  const view = ctx.editor.view;
  let target: number | undefined;
  // The open table cell a menu is opening on, and the tag under the pointer.
  let inCell: { view: EditorView; at: number } | undefined;
  // VS Code merges the context of every ancestor of what was clicked. The
  // editor element and its children carry other plugins' stamps, and
  // CodeMirror restores the content's own, so this one goes on the parent.
  let stamped: HTMLElement | null = null;
  const record = (event: MouseEvent) => {
    const clicked =
      event.target instanceof HTMLElement
        ? EditorView.findFromDOM(event.target)
        : null;
    const cell = clicked === view ? null : clicked;
    const at = cell ? menuTag(cell, event) : undefined;
    inCell = cell && at !== undefined ? { view: cell, at } : undefined;
    target = menuTag(view, event);
    stamped = view.dom.parentElement;
    stamped?.setAttribute(
      CONTEXT_ATTRIBUTE,
      JSON.stringify({ [contributionId("onTag")]: target !== undefined }),
    );
  };
  ctx.effect(() =>
    ctx.editor.extend(
      ViewPlugin.define(() => {
        // Capture: before VS Code's window listener reads the context, and
        // before the table opens its menu.
        view.dom.addEventListener("contextmenu", record, true);
        return {
          destroy() {
            view.dom.removeEventListener("contextmenu", record, true);
            stamped?.removeAttribute(CONTEXT_ATTRIBUTE);
          },
        };
      }),
    ),
  );
  ctx.on("editor/selectionMenu", (items) => {
    // Once: a menu opened from a row or column handle has no tag under it.
    const found = inCell;
    inCell = undefined;
    if (!found) {
      return items;
    }
    const run = () => void selectTagName(found.view, found.at);
    // Edit Tag acts in the open cell, which a press would otherwise close.
    return [...items, { label: t("Edit Tag"), keepsFocus: true, run }];
  });
  ctx.effect(() =>
    ctx.commands.register("editor:edit-tag", () =>
      target === undefined ? false : selectTagName(view, target),
    ),
  );
}
