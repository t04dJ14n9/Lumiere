import type { EditorState } from "@codemirror/state";
import { revealRanges } from "../../webview/ui/pointer-selection";
import { WidgetType, type EditorView } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { languageLabel } from "./code-label";
import { t } from "@workshop/l10n";

/**
 * Whether Live Preview shows a fence's source: the same inclusive test as
 * its block reveal, so the label is exactly where the fence text is hidden.
 */
export function fenceRevealed(
  state: EditorState,
  node: { from: number; to: number },
): boolean {
  return revealRanges(state).some(
    (range) => range.from <= node.to && range.to >= node.from,
  );
}

/**
 * Where the fence's code is. In a list item or quote the parser gives one
 * `CodeText` per line, leaving the markup before each line out.
 */
export function codeSegments(fence: SyntaxNodeRef) {
  return fence.node.getChildren("CodeText");
}

/** The word after the opening fence that names the language. */
export function fenceLanguage(
  state: EditorState,
  node: SyntaxNodeRef,
): string | undefined {
  const info = node.node.getChild("CodeInfo");
  return (
    (info && /^[\w-]+/.exec(state.sliceDoc(info.from, info.to))?.[0]) ||
    undefined
  );
}

/** The fence's language word and its code text. */
export function fenceInfo(
  state: EditorState,
  node: SyntaxNodeRef,
): { language: string | undefined; code: string } {
  return {
    language: fenceLanguage(state, node),
    code: codeSegments(node)
      .map((text) => state.sliceDoc(text.from, text.to))
      .join(""),
  };
}

/** The code of the fence whose opening line holds `position`, as it is now. */
export function fenceCodeAt(state: EditorState, position: number): string {
  // A very long fence may run past what has been parsed so far.
  const tree =
    ensureSyntaxTree(state, state.doc.length, 1_000) ?? syntaxTree(state);
  let node: SyntaxNode | null = tree.resolveInner(position, -1);
  while (node && node.name !== "FencedCode") {
    node = node.parent;
  }
  return node ? fenceInfo(state, node).code : "";
}

/**
 * The language label and copy button inside the hidden opening fence line.
 * A zero-width space keeps the line's own height (its line box), so the
 * line is exactly as tall as the fence text it stands in for.
 */
export class FenceFlair extends WidgetType {
  constructor(
    readonly language: string | undefined,
    private readonly copy: (text: string, button: HTMLButtonElement) => void,
  ) {
    super();
  }
  override eq(other: FenceFlair): boolean {
    return other.language === this.language;
  }
  override toDOM(view: EditorView): HTMLElement {
    const flair = document.createElement("span");
    flair.className = "md-code-flair";
    flair.append("\u200b");
    const label = this.language && languageLabel(`language-${this.language}`);
    if (label) {
      const tag = document.createElement("span");
      tag.className = "code-language";
      tag.textContent = label;
      flair.append(tag);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-code";
    button.textContent = t("Copy");
    button.setAttribute("aria-label", t("Copy code"));
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      this.copy(fenceCodeAt(view.state, view.posAtDOM(flair)), button);
    });
    flair.append(button);
    return flair;
  }
  override ignoreEvent(event: Event): boolean {
    // The button handles its own clicks; elsewhere the line takes the caret.
    return (
      event.target instanceof HTMLElement &&
      event.target.closest(".copy-code") !== null
    );
  }
}

/** Class on the opening fence line while the pointer is anywhere in that fence. */
export const FENCE_HOVERED = "is-fence-hovered";

/**
 * The opening fence line for a Live Preview code line, or null when the line
 * is not part of a fenced block (e.g. indented code has no flair).
 */
export function fenceOpenLine(from: Element | null): HTMLElement | null {
  let line: Element | null =
    from && from.classList.contains("md-code-line") ? from : null;
  while (line?.classList.contains("md-code-line")) {
    if (line.classList.contains("md-code-fence-open")) {
      return line as HTMLElement;
    }
    line = line.previousElementSibling;
  }
  return null;
}

/** Mark the opening fence whose body (or strip) holds the pointer. */
export function setFenceHover(
  root: ParentNode,
  open: HTMLElement | null,
): void {
  for (const el of root.querySelectorAll(
    `.md-code-fence-open.${FENCE_HOVERED}`,
  )) {
    if (el !== open) {
      el.classList.remove(FENCE_HOVERED);
    }
  }
  open?.classList.add(FENCE_HOVERED);
}
