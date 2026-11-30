/**
 * Source-mode unresolved link dimming (Obsidian `.markdown-source-view
 * .is-unresolved`). Live Preview already paints rendered wikilinks; source
 * mode turns LP off. This marks full `[[…]]` / `[…](…)` / `![[…]]` spans for
 * unresolved targets; `links.css` paints them only under `.is-source-mode`.
 */
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { markdownTree } from "../livePreview/api";
import { isUnresolved, unresolvedLinks } from "./api";

const unresolvedMark = Decoration.mark({ class: "is-unresolved" });

/** Mark unresolved wiki / Markdown / embed links for source-mode CSS. */
export function sourceUnresolved(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(update: ViewUpdate): void {
        const unresolvedChanged =
          update.startState.field(unresolvedLinks, false) !==
            update.state.field(unresolvedLinks, false) ||
          markdownTree(update.startState) !== markdownTree(update.state);
        if (update.docChanged || update.viewportChanged || unresolvedChanged) {
          this.decorations = build(update.view);
        }
      }
    },
    { decorations: (value) => value.decorations },
  );
}

/** Unresolved link ranges in `from`–`to` (for tests). */
export function unresolvedSourceMarks(
  state: EditorView["state"],
  from: number,
  to: number,
): { from: number; to: number; href: string }[] {
  const found: { from: number; to: number; href: string }[] = [];
  markdownTree(state).iterate({
    from,
    to,
    enter(node) {
      const link = linkHref(state, node);
      if (link !== undefined && isUnresolved(state, link.href, link.wiki)) {
        found.push({ from: node.from, to: node.to, href: link.href });
      }
    },
  });
  return found;
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const builder = new RangeSetBuilder<ReturnType<typeof Decoration.mark>>();
  markdownTree(state).iterate({
    from: view.viewport.from,
    to: view.viewport.to,
    enter(node) {
      const link = linkHref(state, node);
      if (link !== undefined && isUnresolved(state, link.href, link.wiki)) {
        builder.add(node.from, node.to, unresolvedMark);
      }
    },
  });
  return builder.finish();
}

function linkHref(
  state: EditorView["state"],
  node: {
    name: string;
    from: number;
    to: number;
    node: { getChild(name: string): { from: number; to: number } | null };
  },
): { href: string; wiki: boolean } | undefined {
  const { name, from, to } = node;
  if (name === "WikiLink" || name === "WikiEmbed") {
    const open = name === "WikiEmbed" ? 3 : 2;
    if (to - from < open + 2) {
      return undefined;
    }
    return { href: state.sliceDoc(from + open, to - 2), wiki: true };
  }
  if (name !== "Link") {
    return undefined;
  }
  const url = node.node.getChild("URL");
  if (!url) {
    return undefined;
  }
  let href = state.sliceDoc(url.from, url.to);
  if (href.startsWith("<") && href.endsWith(">")) {
    href = href.slice(1, -1);
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(href)) {
    return undefined;
  }
  return { href, wiki: false };
}
