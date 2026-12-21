import assert from "node:assert/strict";
import test from "node:test";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { JSDOM } from "jsdom";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import {
  diagramSourceSelection,
  projectDiagramSelection,
} from "../../../src/plugins/diagrams/selection";
import { menuSelectionContext } from "../../../src/plugins/editor/menu-context";

const NOTE = "Before.\n```mermaid\nflowchart LR\n  a[Draft]\n```";

class Diagram extends WidgetType {
  toDOM(view: EditorView): HTMLElement {
    const shell = view.dom.ownerDocument.createElement("section");
    shell.className = "hybrid-diagram";
    shell.innerHTML = "<svg><text>Draft</text></svg>";
    return shell;
  }
}

test("the menu on blank diagram space stops offering Copy link after the reader clears a label", () => {
  const { window } = new JSDOM("", { pretendToBeVisual: true });
  const { document } = window;
  const globals = {
    window,
    document,
    Element: window.Element,
    MutationObserver: window.MutationObserver,
  };
  const previous = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  Object.assign(globalThis, globals);
  let view: EditorView | undefined;
  try {
    const fence = Decoration.replace({ widget: new Diagram(), block: true });
    view = new EditorView({
      doc: NOTE,
      parent: document.body,
      extensions: [
        markdownLanguageSupport(),
        EditorView.decorations.of(
          Decoration.set([fence.range(NOTE.indexOf("```"), NOTE.length)]),
        ),
        menuSelectionContext,
        diagramSourceSelection(),
      ],
    });
    const label = view.contentDOM.querySelector("svg text")!;
    const blank = view.contentDOM.querySelector("svg")!;
    const prose = view.contentDOM.querySelector(".cm-line")!;
    const selection = document.getSelection()!;
    const menuHasSelection = (target: Element) => {
      target.dispatchEvent(
        new window.MouseEvent("contextmenu", { bubbles: true, button: 2 }),
      );
      const context = target.closest("[data-vscode-context]")!;
      return JSON.parse(context.getAttribute("data-vscode-context")!)[
        "vscodian.markdown.hasSelection"
      ];
    };

    selection.selectAllChildren(label);
    assert.equal(menuHasSelection(label), true);

    // jsdom has no hit testing: put the DOM caret where the click lands.
    prose.dispatchEvent(new window.MouseEvent("mousedown", { button: 0 }));
    selection.collapse(prose, 0);
    prose.dispatchEvent(new window.MouseEvent("mouseup", { button: 0 }));
    assert.equal(projectDiagramSelection(view), undefined);
    assert.equal(menuHasSelection(blank), false);

    selection.selectAllChildren(prose);
    assert.equal(menuHasSelection(blank), true);
  } finally {
    view?.destroy();
    window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  }
});
