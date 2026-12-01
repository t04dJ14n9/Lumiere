import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

/**
 * Where in `source` the text the reader selected in the rendered diagram is
 * written, as offsets into `source`; undefined when it is not there exactly
 * once. Whitespace is ignored on both sides: Mermaid draws a wrapped label as
 * separate lines with no space between them, and indents the source freely.
 */
export function labelRange(
  source: string,
  selected: string,
): { from: number; to: number } | undefined {
  const needle = selected.replace(/\s+/gu, "");
  if (!needle) {
    return undefined;
  }
  let compact = "";
  const offsets: number[] = [];
  for (let index = 0; index < source.length; index++) {
    if (!/\s/u.test(source[index]!)) {
      compact += source[index];
      offsets.push(index);
    }
  }
  const first = compact.indexOf(needle);
  if (first < 0 || compact.indexOf(needle, first + 1) >= 0) {
    return undefined;
  }
  return {
    from: offsets[first]!,
    to: offsets[first + needle.length - 1]! + 1,
  };
}

/**
 * The source range of text selected in a rendered Mermaid diagram of `view`.
 * CodeMirror ignores a selection made inside a widget, so without this the
 * editor's own selection (often an empty caret elsewhere) is what Copy link to
 * this would capture. The selected label's source when it is written once in
 * the fence, else the diagram's whole source.
 */
export function diagramSelection(
  view: EditorView,
): { from: number; to: number } | undefined {
  const selection = view.contentDOM.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return undefined;
  }
  const svg = svgOf(selection.anchorNode);
  if (!svg || svg !== svgOf(selection.focusNode)) {
    return undefined;
  }
  if (!view.contentDOM.contains(svg)) {
    return undefined;
  }
  let position: number;
  try {
    position = view.posAtDOM(svg);
  } catch {
    return undefined;
  }
  const code = fenceCode(view, position);
  if (!code) {
    return undefined;
  }
  const label = labelRange(
    view.state.sliceDoc(code.from, code.to),
    selection.toString(),
  );
  return label
    ? { from: code.from + label.from, to: code.from + label.to }
    : code;
}

function svgOf(node: Node | null): SVGSVGElement | null {
  const element =
    node instanceof Element ? node : (node?.parentElement ?? null);
  return element?.closest("svg") ?? null;
}

/** The code inside the fenced block at `position`, if there is one. */
function fenceCode(
  view: EditorView,
  position: number,
): { from: number; to: number } | undefined {
  const tree = syntaxTree(view.state);
  for (const side of [1, -1] as const) {
    for (
      let node: SyntaxNode | null = tree.resolveInner(position, side);
      node;
      node = node.parent
    ) {
      if (node.name === "FencedCode") {
        const code = node.getChild("CodeText");
        return code ? { from: code.from, to: code.to } : undefined;
      }
    }
  }
  return undefined;
}
