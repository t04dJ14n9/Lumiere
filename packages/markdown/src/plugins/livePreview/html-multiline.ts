import { StateField } from "@codemirror/state";
import type { EditorState, Transaction } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { changedBlocks } from "./changed-region";
import { treeReached } from "./api";
import { documentTree } from "./document-tree";
import { htmlElements, objectSpan, type HtmlElement } from "./html-elements";
import { HtmlObject } from "./html-widget";
import { htmlRenderer } from "./inline-html";
import { inlineRevealRange, revealed } from "./registry";

/** An element over more than one line whose inside is not Markdown. */
type Spanning = Pick<HtmlElement, "from" | "to" | "name" | "drawing">;

/**
 * The objects, and never-drawn elements, over several lines in `from`–`to`.
 * Only nodes over several lines are entered, so a note of one-line blocks
 * costs a glance at each block.
 */
function spanningIn(state: EditorState, from: number, to: number): Spanning[] {
  const found: Spanning[] = [];
  // Most notes hold no tag at all, and must not pay a walk before first paint.
  if (!state.sliceDoc(from, to).includes("<")) {
    return found;
  }
  const tree = state.field(documentTree);
  tree.iterate({
    from,
    to,
    enter(node) {
      if (state.doc.lineAt(node.from).to >= node.to) {
        return false;
      }
      if (!node.node.getChild("HTMLTag")) {
        return undefined;
      }
      for (const each of htmlElements(state, tree, node.node).values()) {
        const isSpanning = state.doc.lineAt(each.from).to < each.to;
        if (isSpanning && each.drawing !== "styled") {
          found.push(each);
        }
      }
      return undefined;
    },
  });
  return found.sort((a, b) => a.from - b.from);
}

/** Keeps the list up to date, looking again only where the tree changed. */
function update(
  value: readonly Spanning[],
  tr: Transaction,
): readonly Spanning[] {
  const { state } = tr;
  const tree = state.field(documentTree);
  if (!tr.docChanged) {
    const reached = treeReached(tr);
    if (reached === undefined) {
      return value;
    }
    return [
      ...value.filter((each) => each.to < reached),
      ...spanningIn(state, reached, tree.length),
    ];
  }
  const region = changedBlocks(tr);
  if (!region) {
    return spanningIn(state, 0, tree.length);
  }
  const moved = value.map((each) => ({
    ...each,
    from: tr.changes.mapPos(each.from, 1),
    to: tr.changes.mapPos(each.to, -1),
  }));
  return [
    ...moved.filter((each) => each.to < region.from),
    ...spanningIn(state, region.from, region.to),
    ...moved.filter((each) => each.from > region.to),
  ];
}

/** The outermost of the listed elements whose source does not show. */
function draw(
  state: EditorState,
  elements: readonly Spanning[],
): DecorationSet {
  const render = state.facet(htmlRenderer);
  if (!render || elements.length === 0) {
    return Decoration.none;
  }
  let end = -1;
  const ranges = elements.flatMap((element) => {
    if (element.from < end) {
      return [];
    }
    end = element.to;
    if (element.drawing === "source") {
      return [];
    }
    const { from, to } = objectSpan(state, element);
    const touched = inlineRevealRange(state, from, to);
    if (revealed(state, touched.from, touched.to)) {
      return [];
    }
    const source = state.sliceDoc(from, to);
    const widget = new HtmlObject(state, { source, element, render });
    return [Decoration.replace({ widget }).range(from, to)];
  });
  return Decoration.set(ranges);
}

export const multilineHtml = StateField.define<{
  elements: readonly Spanning[];
  decorations: DecorationSet;
}>({
  create(state) {
    const elements = spanningIn(state, 0, state.field(documentTree).length);
    return { elements, decorations: draw(state, elements) };
  },
  update(value, tr) {
    const elements = update(value.elements, tr);
    return { elements, decorations: draw(tr.state, elements) };
  },
  provide: (field) =>
    EditorView.decorations.from(field, (value) => value.decorations),
});
