import { syntaxTree } from "@codemirror/language";
import {
  EditorState,
  Prec,
  Transaction,
  type Extension,
  type Text,
} from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { menuContext } from "../../shared/menu-context";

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

export type DiagramSourceRange = { from: number; to: number };

export type DiagramSourceMemory = DiagramSourceRange & { text: string };

/**
 * The typographic mermaid range to remember after a live mapping, a cleared
 * DOM selection (the command palette steals focus and CodeMirror writes its
 * caret over the label), or a later selection elsewhere.
 */
export function nextDiagramSourceMemory(input: {
  live: DiagramSourceMemory | undefined;
  foreignSelection: boolean;
  /** Only its length and the remembered slice are read, never the whole text. */
  doc: Pick<Text, "length" | "sliceString">;
  previous: DiagramSourceMemory | undefined;
}): DiagramSourceMemory | undefined {
  if (input.live) {
    return input.live;
  }
  if (input.foreignSelection) {
    return undefined;
  }
  const previous = input.previous;
  if (!previous) {
    return undefined;
  }
  if (
    previous.from < 0 ||
    previous.to > input.doc.length ||
    input.doc.sliceString(previous.from, previous.to) !== previous.text
  ) {
    return undefined;
  }
  return previous;
}

const memory = new WeakMap<EditorView, DiagramSourceMemory>();

type KeptDom = {
  svg: SVGSVGElement;
  anchorNode: Node;
  anchorOffset: number;
  focusNode: Node;
  focusOffset: number;
};

const keptDom = new WeakMap<EditorView, KeptDom>();

/**
 * The source range of text selected in a rendered Mermaid diagram of `view`.
 * CodeMirror ignores a selection made inside a widget, so without this the
 * editor's own selection (often an empty caret elsewhere) is what Copy link to
 * this would capture. The selected label's source when it is written once in
 * the fence, else the diagram's whole source.
 *
 * The live DOM selection is also remembered: opening the command palette, or
 * a CodeMirror update while the editor is focused, often collapses that
 * typographic selection before captureSelection runs.
 */
export function projectDiagramSelection(
  view: EditorView,
): DiagramSourceRange | undefined {
  syncDiagramSourceMemory(view);
  const live = liveDiagramSource(view);
  if (live) {
    return { from: live.from, to: live.to };
  }
  const saved = memory.get(view);
  return saved ? { from: saved.from, to: saved.to } : undefined;
}

/** @deprecated Use projectDiagramSelection. */
export const diagramSelection = projectDiagramSelection;

function liveDiagramSource(view: EditorView): DiagramSourceMemory | undefined {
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
  const code = fenceCode(view.state, position);
  if (!code) {
    return undefined;
  }
  const range = selectedDiagramSource(view.state, code, svg, selection);
  return {
    ...range,
    text: view.state.sliceDoc(range.from, range.to),
  };
}

/**
 * The source of what `selection` selects in `svg`, the drawing of the fence
 * whose code is `code`: the selected label's source when it is written once
 * and the selection stays within one node, else the whole fence. The
 * lightbox's clone is mapped by this too, so both views copy the same thing.
 */
export function selectedDiagramSource(
  state: EditorState,
  code: DiagramSourceRange,
  svg: SVGSVGElement,
  selection: Selection,
): DiagramSourceRange {
  const body = state.sliceDoc(code.from, code.to);
  const label = spansSeveralNodes(selection.getRangeAt(0), svg)
    ? undefined
    : labelRange(body, selection.toString());
  return label
    ? { from: code.from + label.from, to: code.from + label.to }
    : code;
}

/**
 * Whether the selection touches more than one diagram node. The text of
 * neighbouring nodes can be adjacent in the source (a mindmap writes one node
 * per line), so matching the text alone would link a narrow slice of the
 * source instead of the whole diagram.
 */
function spansSeveralNodes(range: Range, svg: SVGSVGElement): boolean {
  let touched = 0;
  for (const node of svg.querySelectorAll(".node")) {
    if (range.intersectsNode(node) && ++touched > 1) {
      return true;
    }
  }
  return false;
}

function isForeignTypographicSelection(
  view: EditorView,
  live: DiagramSourceMemory | undefined,
): boolean {
  if (live) {
    return false;
  }
  const selection = view.contentDOM.ownerDocument.getSelection();
  if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
    return true;
  }
  return !view.state.selection.main.empty;
}

export function syncDiagramSourceMemory(view: EditorView): void {
  const live = liveDiagramSource(view);
  const next = nextDiagramSourceMemory({
    live,
    foreignSelection: isForeignTypographicSelection(view, live),
    doc: view.state.doc,
    previous: memory.get(view),
  });
  if (next) {
    memory.set(view, next);
  } else {
    memory.delete(view);
  }
  const selection = view.contentDOM.ownerDocument.getSelection();
  if (live && selection && !selection.isCollapsed) {
    const svg = svgOf(selection.anchorNode);
    if (
      svg &&
      selection.anchorNode &&
      selection.focusNode &&
      view.contentDOM.contains(svg)
    ) {
      keptDom.set(view, {
        svg,
        anchorNode: selection.anchorNode,
        anchorOffset: selection.anchorOffset,
        focusNode: selection.focusNode,
        focusOffset: selection.focusOffset,
      });
      return;
    }
  }
  const kept = keptDom.get(view);
  if (!memory.get(view) || (kept && !kept.svg.isConnected)) {
    keptDom.delete(view);
  }
}

function restoreKeptDom(view: EditorView): void {
  const kept = keptDom.get(view);
  const selection = view.contentDOM.ownerDocument.getSelection();
  if (!kept?.svg.isConnected || !selection || !memory.get(view)) {
    return;
  }
  if (!kept.anchorNode.isConnected || !kept.focusNode.isConnected) {
    keptDom.delete(view);
    return;
  }
  const active = view.contentDOM.ownerDocument.activeElement;
  if (
    active &&
    active !== view.contentDOM.ownerDocument.body &&
    !view.dom.contains(active)
  ) {
    return;
  }
  if (
    selection.anchorNode === kept.anchorNode &&
    selection.anchorOffset === kept.anchorOffset &&
    selection.focusNode === kept.focusNode &&
    selection.focusOffset === kept.focusOffset &&
    !selection.isCollapsed
  ) {
    return;
  }
  selection.setBaseAndExtent(
    kept.anchorNode,
    kept.anchorOffset,
    kept.focusNode,
    kept.focusOffset,
  );
}

function stampMermaidMenuContext(view: EditorView, event: Event): void {
  const target = event.target;
  const shell =
    target instanceof Element ? target.closest(".hybrid-diagram") : null;
  if (!projectDiagramSelection(view)) {
    // Let the editor's current menu context win over a previous label's.
    shell?.removeAttribute("data-vscode-context");
    return;
  }
  const context = menuContext(true);
  view.dom.setAttribute("data-vscode-context", context);
  shell?.setAttribute("data-vscode-context", context);
}

/**
 * CodeMirror maps a typographic selection inside a widget to a caret at the
 * fence, which would reveal Mermaid source. Drop that adopted "select".
 */
export const mermaidSelectionFilter = EditorState.transactionFilter.of(
  (transaction) => {
    if (
      transaction.docChanged ||
      !transaction.selection ||
      transaction.annotation(Transaction.userEvent) !== "select" ||
      typeof document === "undefined"
    ) {
      return transaction;
    }
    const node = document.getSelection()?.anchorNode ?? null;
    const element =
      node instanceof Element ? node : (node?.parentElement ?? null);
    return element?.closest("svg")?.closest(".hybrid-diagram")
      ? []
      : transaction;
  },
);

/**
 * Remember typographic mermaid selections so Copy link to this still sees
 * them after the command palette (or a CodeMirror update) clears the DOM
 * selection, and stamp the VS Code context menu so Copy link is offered.
 */
export function diagramSourceSelection(): Extension {
  return [
    mermaidSelectionFilter,
    Prec.highest(
      EditorView.domEventHandlers({
        keydown: (event, view) => {
          releaseLabelOnCaretKey(view, event);
          return false;
        },
      }),
    ),
    ViewPlugin.define(watchDiagramSelection),
  ];
}

function forgetDiagramSource(view: EditorView): void {
  memory.delete(view);
  keptDom.delete(view);
}

const CARET_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/**
 * A caret key while a label is selected moves the editor's caret, which
 * mermaidSelectionFilter would drop while the DOM selection is still on the
 * label: let the label go first. Ctrl/Cmd chords (copy, the palette) keep it.
 */
function releaseLabelOnCaretKey(view: EditorView, event: KeyboardEvent): void {
  if (
    event.ctrlKey ||
    event.metaKey ||
    !CARET_KEYS.has(event.key) ||
    !liveDiagramSource(view)
  ) {
    return;
  }
  forgetDiagramSource(view);
  view.contentDOM.ownerDocument.getSelection()?.removeAllRanges();
}

/**
 * Whether the editor's own selection moved: a range, or a caret moved by the
 * keyboard or Vim. The reader moved on, so a selected label goes. The command
 * palette and CodeMirror redrawing its caret leave the selection as it was.
 */
function hasSelectionMoved(update: ViewUpdate): boolean {
  return (
    update.selectionSet &&
    !update.startState.selection.eq(update.state.selection)
  );
}

function watchDiagramSelection(view: EditorView): PluginValue {
  const doc = view.contentDOM.ownerDocument;
  // A pointer press that leaves no label selected is the reader moving on,
  // not the command palette (which takes focus without one): forget the
  // label, or it would be selected again and linked later. A press also
  // holds off the restore below, which would fight the pointer.
  let isPressed = false;
  const forgetIfPressedAway = (): boolean => {
    if (!isPressed || liveDiagramSource(view)) {
      return false;
    }
    forgetDiagramSource(view);
    return true;
  };
  const onChange = (): void => {
    if (!forgetIfPressedAway()) {
      syncDiagramSourceMemory(view);
    }
  };
  const onPress = (event: MouseEvent): void => {
    isPressed = event.button === 0;
  };
  const onRelease = (): void => {
    const forgotten = forgetIfPressedAway();
    isPressed = false;
    if (!forgotten) {
      syncDiagramSourceMemory(view);
    }
  };
  const onMenu = (event: Event): void => {
    syncDiagramSourceMemory(view);
    stampMermaidMenuContext(view, event);
  };
  doc.addEventListener("selectionchange", onChange);
  view.dom.addEventListener("mousedown", onPress, true);
  doc.addEventListener("mouseup", onRelease, true);
  view.dom.addEventListener("contextmenu", onMenu, true);
  return {
    update(update) {
      if (hasSelectionMoved(update)) {
        forgetDiagramSource(view);
        return;
      }
      syncDiagramSourceMemory(view);
      const target = keptDom.get(view);
      if (isPressed || !memory.get(view) || !target) {
        return;
      }
      queueMicrotask(() => {
        if (!isPressed && memory.get(view) && keptDom.get(view) === target) {
          restoreKeptDom(view);
        }
      });
    },
    destroy() {
      doc.removeEventListener("selectionchange", onChange);
      view.dom.removeEventListener("mousedown", onPress, true);
      doc.removeEventListener("mouseup", onRelease, true);
      view.dom.removeEventListener("contextmenu", onMenu, true);
      forgetDiagramSource(view);
    },
  };
}

function svgOf(node: Node | null): SVGSVGElement | null {
  const element =
    node instanceof Element ? node : (node?.parentElement ?? null);
  return element?.closest("svg") ?? null;
}

/**
 * The code inside the fenced block at `position`, if there is one.
 * @lezer/markdown may emit one `CodeText` per line when markers (for
 * example `QuoteMark` in a blockquote) or other non-adjacent gaps sit
 * between lines, so this spans the first `CodeText` to the last.
 */
export function fenceCode(
  state: EditorState,
  position: number,
): { from: number; to: number } | undefined {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (
      let node: SyntaxNode | null = tree.resolveInner(position, side);
      node;
      node = node.parent
    ) {
      if (node.name === "FencedCode") {
        const codes = node.getChildren("CodeText");
        const first = codes[0];
        const last = codes[codes.length - 1];
        return first && last ? { from: first.from, to: last.to } : undefined;
      }
    }
  }
  return undefined;
}
