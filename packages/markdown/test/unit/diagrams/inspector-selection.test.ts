import assert from "node:assert/strict";
import test from "node:test";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { JSDOM } from "jsdom";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { bindDiagramInspector } from "../../../src/plugins/diagrams/diagram-dialog";
import { projectDiagramOrInspectorSelection } from "../../../src/plugins/diagrams/inspected-selection";
import { projectDiagramSelection } from "../../../src/plugins/diagrams/selection";

const CODE =
  "flowchart LR\n  intake[Intake request] --> review[Review the draft]";
const NOTE = `Before.\n\`\`\`mermaid\n${CODE}\n\`\`\`\nAfter.`;
const FENCE = {
  from: NOTE.indexOf(CODE),
  to: NOTE.indexOf(CODE) + CODE.length,
};
const REVIEW = NOTE.indexOf("Review the draft");

/** A drawn diagram of two nodes, as the renderer leaves it in the note. */
class Diagram extends WidgetType {
  toDOM(view: EditorView): HTMLElement {
    const shell = view.dom.ownerDocument.createElement("section");
    shell.className = "hybrid-block hybrid-diagram";
    shell.innerHTML =
      '<div class="markdown-rendered"><pre data-fence="mermaid">' +
      '<svg viewBox="0 0 400 100">' +
      '<g class="node"><text>Intake request</text></g>' +
      '<g class="node"><text>Review the draft</text></g>' +
      "</svg></pre></div>";
    return shell;
  }
}

const GLOBALS = [
  "window",
  "document",
  "Element",
  "HTMLElement",
  "MutationObserver",
  "AbortController",
] as const;

interface Scene {
  window: JSDOM["window"];
  view: EditorView;
  /** Opens the diagram's lightbox, as its Inspect button does. */
  inspect(): HTMLDialogElement;
  /** The nodes of the drawing in the note, or of the lightbox's clone. */
  nodes(root: Element): Element[];
  selectNodes(first: Element, last: Element): void;
}

/** A note with one drawn diagram, the way the editor holds it. */
function withScene(run: (scene: Scene) => void): void {
  const dom = new JSDOM("", { pretendToBeVisual: true });
  const globals = globalThis as Record<string, unknown>;
  const previous = GLOBALS.map((name) => globals[name]);
  for (const name of GLOBALS) {
    globals[name] =
      name === "window" ? dom.window : (dom.window as never)[name];
  }
  const { document } = dom.window;
  const controller = new dom.window.AbortController();
  const fence = Decoration.replace({ widget: new Diagram(), block: true });
  const view = new EditorView({
    doc: NOTE,
    parent: document.body,
    extensions: [
      markdownLanguageSupport(),
      EditorView.decorations.of(
        Decoration.set([
          fence.range(NOTE.indexOf("```"), NOTE.indexOf("\nAfter.")),
        ]),
      ),
    ],
  });
  try {
    run({
      window: dom.window,
      view,
      inspect() {
        const host = view.dom.querySelector("pre") as HTMLElement;
        bindDiagramInspector(host, controller.signal)!.click();
        return document.querySelector("dialog")!;
      },
      nodes: (root) => [...root.querySelectorAll(".node")],
      selectNodes(first, last) {
        document
          .getSelection()!
          .setBaseAndExtent(first, 0, last, last.childNodes.length);
      },
    });
  } finally {
    controller.abort();
    view.destroy();
    dom.window.close();
    GLOBALS.forEach((name, index) => {
      globals[name] = previous[index];
    });
  }
}

test("a label selected in the lightbox maps to its source in the fence", () => {
  withScene(({ view, inspect, nodes, selectNodes }) => {
    const dialog = inspect();
    const review = nodes(dialog)[1]!;
    selectNodes(review, review);
    assert.deepEqual(projectDiagramOrInspectorSelection(view), {
      from: REVIEW,
      to: REVIEW + "Review the draft".length,
    });
  });
});

test("a selection across two nodes of the lightbox maps to the whole fence", () => {
  withScene(({ view, inspect, nodes, selectNodes }) => {
    const [first, last] = nodes(inspect());
    selectNodes(first!, last!);
    assert.deepEqual(projectDiagramOrInspectorSelection(view), FENCE);
  });
});

test("the lightbox with nothing selected refers to the whole fence", () => {
  withScene(({ view, inspect }) => {
    inspect();
    assert.deepEqual(projectDiagramOrInspectorSelection(view), FENCE);
  });
});

test("a label selected in the note behind the lightbox is not what it refers to", () => {
  withScene(({ view, inspect, nodes, selectNodes }) => {
    const behind = nodes(view.dom)[0]!;
    inspect();
    selectNodes(behind, behind);
    assert.deepEqual(projectDiagramOrInspectorSelection(view), FENCE);
  });
});

test("the same label in the note and in the lightbox maps to the same source", () => {
  withScene(({ view, inspect, nodes, selectNodes }) => {
    const inNote = nodes(view.dom)[1]!;
    selectNodes(inNote, inNote);
    const expected = projectDiagramSelection(view);
    assert.ok(expected);
    const dialog = inspect();
    const inLightbox = nodes(dialog)[1]!;
    selectNodes(inLightbox, inLightbox);
    assert.deepEqual(projectDiagramOrInspectorSelection(view), expected);
  });
});

test("closing the lightbox gives the note's own selection back", () => {
  withScene(({ view, inspect }) => {
    const dialog = inspect();
    assert.deepEqual(projectDiagramOrInspectorSelection(view), FENCE);
    (
      dialog.querySelector("[aria-label='Close diagram']") as HTMLElement
    ).click();
    assert.equal(projectDiagramOrInspectorSelection(view), undefined);
  });
});

test("a right-click in the lightbox offers the copy links, and nothing that edits the note", () => {
  withScene(({ inspect }) => {
    const context = JSON.parse(
      inspect().getAttribute("data-vscode-context") ?? "{}",
    );
    assert.equal(context.webviewSection, "diagramInspector");
    assert.equal(context["lumiere.markdown.hasSelection"], true);
  });
});
