import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { decodeDataValue } from "../../markdown/html/helpers";
import { fenceCode, type DiagramSourceRange } from "./selection";

/**
 * The code of the fence of this note that `drawing` (a rendered diagram of
 * the editor) draws, or undefined when it is not one: an embedded note's
 * diagram is a fence of another file.
 *
 * A diagram fence is a widget of its own, so the position of its DOM is the
 * fence. A callout is one widget for the whole quote: the position of a
 * diagram inside it is the start of the quote, and which of the quote's
 * fences it draws is told by the source the renderer left on the drawing.
 */
export function fenceOfDrawing(
  view: EditorView,
  drawing: Element,
): DiagramSourceRange | undefined {
  if (drawing.closest(".note-embed")) {
    return undefined;
  }
  let position: number;
  try {
    position = view.posAtDOM(drawing);
  } catch {
    return undefined;
  }
  return (
    fenceCode(view.state, position) ??
    fenceInCallout(view.state, position, drawing)
  );
}

/** What the renderer left on the fence's `<pre>`: its language and source text. */
function renderedFence(
  drawing: Element,
): { language: string; source: string } | undefined {
  const host = drawing.closest("pre[data-fence]");
  return host instanceof HTMLElement
    ? {
        language: host.dataset.fence ?? "",
        source: decodeDataValue(host.dataset.source ?? ""),
      }
    : undefined;
}

/**
 * The one fence in the quote starting at `position` that is written as the
 * rendered one. Two alike cannot be told apart (the renderer says nothing of
 * where a fence was), and then none is taken: a wrong fence is worse than
 * none.
 */
function fenceInCallout(
  state: EditorState,
  position: number,
  drawing: Element,
): DiagramSourceRange | undefined {
  const rendered = renderedFence(drawing);
  const quote = quoteAt(state, position);
  if (!rendered || !quote) {
    return undefined;
  }
  const found: DiagramSourceRange[] = [];
  syntaxTree(state).iterate({
    from: quote.from,
    to: quote.to,
    enter(ref) {
      if (ref.name !== "FencedCode") {
        return undefined;
      }
      const code = codeOf(ref.node);
      if (
        code &&
        languageOf(state, ref.node) === rendered.language &&
        sameText(state.sliceDoc(code.from, code.to), rendered.source)
      ) {
        found.push(code);
      }
      return false;
    },
  });
  return found.length === 1 ? found[0] : undefined;
}

function quoteAt(state: EditorState, position: number): SyntaxNode | undefined {
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, 1);
    node;
    node = node.parent
  ) {
    if (node.name === "Blockquote") {
      return node;
    }
  }
  return undefined;
}

/** First `CodeText` to the last: a quoted fence has one per line. */
function codeOf(fence: SyntaxNode): DiagramSourceRange | undefined {
  const codes = fence.getChildren("CodeText");
  const first = codes[0];
  const last = codes[codes.length - 1];
  return first && last ? { from: first.from, to: last.to } : undefined;
}

function languageOf(state: EditorState, fence: SyntaxNode): string {
  const info = fence.getChild("CodeInfo");
  return info
    ? (
        state.sliceDoc(info.from, info.to).trim().split(/\s+/u)[0] ?? ""
      ).toLowerCase()
    : "";
}

/** The renderer strips the quote's `>` and a fence's indent: only the text is compared. */
function sameText(written: string, rendered: string): boolean {
  const squash = (text: string) => text.replace(/\s+/gu, "");
  return squash(written.replace(/^[ \t]*>/gmu, "")) === squash(rendered);
}
