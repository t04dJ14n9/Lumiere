import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import {
  isBlockControl,
  isNativeSelectableLabelTarget,
} from "../../webview/ui/block-pointer";
import {
  DIAGRAM_SELECTED_CLASS,
  EXTERNAL_TEXT_SELECTION_CLASS,
  caretAfterClearingExternalSelection,
  diagramPressAction,
  createDiagramClickGuard,
  isExternalTextSelection,
  nextSelectedDiagram,
  selectionTouchesDiagram,
} from "./diagram-chrome";

export type DiagramRange = { from: number; to: number };

export const selectDiagram = StateEffect.define<DiagramRange | null>();

/**
 * The Mermaid block a click selected. Any other editor selection or
 * document change lets it go, as a selected image does.
 */
export const selectedDiagram = StateField.define<DiagramRange | null>({
  create: () => null,
  update(value, transaction) {
    let selected: DiagramRange | null | undefined;
    for (const effect of transaction.effects) {
      if (effect.is(selectDiagram)) {
        selected = effect.value;
      }
    }
    return nextSelectedDiagram({
      current: value,
      ...(selected !== undefined ? { selected } : {}),
      docChanged: transaction.docChanged,
      selectionSet: Boolean(transaction.selection),
    });
  },
});

function diagramShells(view: EditorView): HTMLElement[] {
  return [...view.contentDOM.querySelectorAll(".hybrid-diagram")].filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  );
}

function rangeOfShell(
  view: EditorView,
  shell: HTMLElement,
): DiagramRange | null {
  const from = view.posAtDOM(shell);
  const node = syntaxTree(view.state).resolveInner(from, 1);
  for (
    let current: typeof node | null = node;
    current;
    current = current.parent
  ) {
    if (current.name === "FencedCode") {
      return { from: current.from, to: current.to };
    }
  }
  let to: number;
  try {
    to = view.posAtDOM(shell, 1);
  } catch {
    to = from;
  }
  if (to <= from) {
    return { from, to: Math.min(view.state.doc.length, from + 1) };
  }
  return { from, to };
}

function diagramsInView(view: EditorView): DiagramRange[] {
  const out: DiagramRange[] = [];
  for (const shell of diagramShells(view)) {
    const range = rangeOfShell(view, shell);
    if (range) {
      out.push(range);
    }
  }
  return out;
}

function sameRange(a: DiagramRange, b: DiagramRange): boolean {
  return a.from === b.from && a.to === b.to;
}

function editorHasExternalTextSelection(view: EditorView): boolean {
  const ranges = view.state.selection.ranges.map((range) => ({
    from: range.from,
    to: range.to,
  }));
  return isExternalTextSelection({
    empty: view.state.selection.ranges.every((range) => range.empty),
    touchesDiagram: selectionTouchesDiagram(ranges, diagramsInView(view)),
  });
}

/** Paint selected / leftover-chrome classes from the current editor state. */
export function syncDiagramChrome(view: EditorView): void {
  const external = editorHasExternalTextSelection(view);
  view.dom.classList.toggle(EXTERNAL_TEXT_SELECTION_CLASS, external);
  const selected = view.state.field(selectedDiagram, false) ?? null;
  for (const shell of diagramShells(view)) {
    const range = rangeOfShell(view, shell);
    const on = Boolean(selected && range && sameRange(selected, range));
    shell.classList.toggle(DIAGRAM_SELECTED_CLASS, on);
  }
}

function onDiagramMouseDown(
  view: EditorView,
  event: MouseEvent,
  clickGuard: ReturnType<typeof createDiagramClickGuard>,
): void {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const shell = target.closest(".hybrid-diagram");
  if (!(shell instanceof HTMLElement) || !view.contentDOM.contains(shell)) {
    return;
  }
  const range = rangeOfShell(view, shell);
  if (!range) {
    return;
  }
  const action = diagramPressAction({
    button: event.button,
    onControl: isBlockControl(shell, target),
    onNativeSelectableLabel: isNativeSelectableLabelTarget(target),
    externalTextSelection: editorHasExternalTextSelection(view),
  });
  if (action === "ignore") {
    return;
  }
  const effects = selectDiagram.of(range);
  if (action === "select-and-clear-text") {
    // Capture before CM or the controls see the press; dispatch removes the catcher.
    clickGuard.blockPress(event);
    const head = caretAfterClearingExternalSelection({
      head: view.state.selection.main.head,
      diagramFrom: range.from,
      diagramTo: range.to,
    });
    view.dispatch({
      selection: EditorSelection.cursor(head),
      effects,
    });
    return;
  }
  view.dispatch({ effects });
}

/** Click-to-select a Mermaid diagram and hide its chrome during outside text selection. */
export function diagramSelection(): Extension {
  return [
    selectedDiagram,
    ViewPlugin.define((view: EditorView) => {
      const clickGuard = createDiagramClickGuard();
      const onMouseDown = (event: MouseEvent): void => {
        clickGuard.beginPress();
        onDiagramMouseDown(view, event, clickGuard);
      };
      view.dom.addEventListener("mousedown", onMouseDown, true);
      view.dom.addEventListener("click", clickGuard.onClick, true);
      return {
        update(update) {
          const before = update.startState.field(selectedDiagram, false);
          const after = update.state.field(selectedDiagram, false);
          if (
            update.docChanged ||
            update.selectionSet ||
            update.viewportChanged ||
            before !== after
          ) {
            syncDiagramChrome(view);
          }
        },
        destroy() {
          view.dom.removeEventListener("mousedown", onMouseDown, true);
          view.dom.removeEventListener("click", clickGuard.onClick, true);
          view.dom.classList.remove(EXTERNAL_TEXT_SELECTION_CLASS);
          for (const shell of diagramShells(view)) {
            shell.classList.remove(DIAGRAM_SELECTED_CLASS);
          }
        },
      };
    }),
  ];
}
