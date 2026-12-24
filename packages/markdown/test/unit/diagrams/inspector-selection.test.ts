import assert from "node:assert/strict";
import test from "node:test";
import { ensureSyntaxTree } from "@codemirror/language";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { JSDOM } from "jsdom";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { encodeDataValue } from "../../../src/markdown/html/helpers";
import { bindDiagramInspector } from "../../../src/plugins/diagrams/diagram-dialog";
import { inspectorMenuStamp } from "../../../src/plugins/diagrams/inspected-menu";
import { projectDiagramOrInspectorSelection } from "../../../src/plugins/diagrams/inspected-selection";
import { projectDiagramSelection } from "../../../src/plugins/diagrams/selection";
import { projectedRange } from "../../../src/plugins/editor/capture-range";

const CODE =
  "flowchart LR\n  intake[Intake request] --> review[Review the draft]";
const OTHER_CODE = "flowchart LR\n  one[First] --> two[Second]";

/** The two nodes a rendered `CODE` has, in a `<pre>` as the renderer leaves it. */
function drawing(document: Document, code: string, nodes: string[]) {
  const pre = document.createElement("pre");
  pre.dataset.fence = "mermaid";
  pre.dataset.source = encodeDataValue(`${code}\n`);
  pre.innerHTML = `<svg viewBox="0 0 400 100">${nodes
    .map((text) => `<g class="node"><text>${text}</text></g>`)
    .join("")}</svg>`;
  return pre;
}

const NODES = ["Intake request", "Review the draft"];

/** A fence's own widget, as the diagrams plugin draws one. */
const FENCE_NOTE = `Before.\n\`\`\`mermaid\n${CODE}\n\`\`\`\nAfter.`;
const fenceWidget = (document: Document) => {
  const shell = document.createElement("section");
  shell.className = "hybrid-block hybrid-diagram";
  shell.append(drawing(document, CODE, NODES));
  return shell;
};

/** `code` as a fence in a quote: the `>` of each line stays in the source. */
const quoted = (code: string) =>
  `> \`\`\`mermaid\n> ${code.replace("\n", "\n>")}\n> \`\`\``;

/**
 * A callout is one widget for the whole quote, with its diagrams inside: a
 * note whose quote holds `CODE` and then `second`.
 */
const calloutNote = (second: string) =>
  `Before.\n\n> [!NOTE] Title\n> text\n>\n${quoted(CODE)}\n>\n${quoted(second)}\n\nTail.`;
const calloutWidget = (second: string) => (document: Document) => {
  const callout = document.createElement("div");
  callout.className = "callout";
  callout.append(
    drawing(document, CODE, NODES),
    drawing(document, second, ["First", "Second"]),
  );
  return callout;
};

/** An embedded note's diagram, which is a fence of another file. */
const EMBED_NOTE = "Before.\n\n![[Other]]\n\nTail.";
const embedWidget = (document: Document) => {
  const section = document.createElement("section");
  section.className = "note-embed";
  section.append(drawing(document, CODE, NODES));
  return section;
};

const GLOBALS = [
  "window",
  "document",
  "Element",
  "HTMLElement",
  "Node",
  "MutationObserver",
  "AbortController",
] as const;

class Widget extends WidgetType {
  constructor(private readonly build: (document: Document) => HTMLElement) {
    super();
  }
  toDOM(view: EditorView): HTMLElement {
    return this.build(view.dom.ownerDocument);
  }
}

interface Scene {
  window: JSDOM["window"];
  view: EditorView;
  /** Opens the lightbox of the `index`th drawing, as its Inspect button does. */
  inspect(index?: number): HTMLDialogElement;
  /** The nodes of the drawing in `root`: the note, or the lightbox's clone. */
  nodes(root: Element): Element[];
  selectNodes(first: Element, last: Element): void;
  contextMenu(target: Element): void;
}

/** A note whose `replaced` text the editor draws as `build`'s widget. */
function withScene(
  options: {
    note: string;
    /** The first and the last text of what the widget replaces. */
    replaced: [string, string];
    build: (document: Document) => HTMLElement;
  },
  run: (scene: Scene) => void,
): void {
  const { note, replaced, build } = options;
  const dom = new JSDOM("", { pretendToBeVisual: true });
  const globals = globalThis as Record<string, unknown>;
  const previous = GLOBALS.map((name) => globals[name]);
  for (const name of GLOBALS) {
    globals[name] =
      name === "window" ? dom.window : (dom.window as never)[name];
  }
  const { document } = dom.window;
  const controller = new dom.window.AbortController();
  const from = note.indexOf(replaced[0]);
  const to = note.lastIndexOf(replaced[1]) + replaced[1].length;
  const view = new EditorView({
    doc: note,
    parent: document.body,
    extensions: [
      markdownLanguageSupport(),
      EditorView.decorations.of(
        Decoration.set([
          Decoration.replace({
            widget: new Widget(build),
            block: true,
          }).range(from, to),
        ]),
      ),
      inspectorMenuStamp(),
    ],
  });
  // On a busy machine the first parse can stop at its time limit.
  ensureSyntaxTree(view.state, note.length, 1e9);
  try {
    run({
      window: dom.window,
      view,
      inspect(index = 0) {
        const host = view.dom.querySelectorAll("pre")[index] as HTMLElement;
        bindDiagramInspector(host, controller.signal)!.click();
        return document.querySelector("dialog")!;
      },
      nodes: (root) => [...root.querySelectorAll(".node")],
      selectNodes(first, last) {
        document
          .getSelection()!
          .setBaseAndExtent(first, 0, last, last.childNodes.length);
      },
      contextMenu(target) {
        target.dispatchEvent(
          new dom.window.MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            button: 2,
          }),
        );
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

const fenceScene = {
  note: FENCE_NOTE,
  replaced: ["```mermaid", "```"] as [string, string],
  build: fenceWidget,
};
const calloutScene = (second: string) => ({
  note: calloutNote(second),
  replaced: ["> [!NOTE]", "> ```"] as [string, string],
  build: calloutWidget(second),
});
const embedScene = {
  note: EMBED_NOTE,
  replaced: ["![[Other]]", "![[Other]]"] as [string, string],
  build: embedWidget,
};

const rangeOf = (note: string, text: string, after = 0) => {
  const from = note.indexOf(text, after);
  return { from, to: from + text.length };
};

/** What the dialog's right-click menu is told, or undefined when nothing is stamped. */
function stamped(dialog: Element): Record<string, unknown> | undefined {
  const value = dialog.getAttribute("data-vscode-context");
  return value === null ? undefined : JSON.parse(value);
}

test("a label selected in the lightbox maps to its source in the fence", () => {
  withScene(fenceScene, ({ view, inspect, nodes, selectNodes }) => {
    const review = nodes(inspect())[1]!;
    selectNodes(review, review);
    assert.deepEqual(
      projectDiagramOrInspectorSelection(view),
      rangeOf(FENCE_NOTE, "Review the draft"),
    );
  });
});

test("a selection across two nodes of the lightbox maps to the whole fence", () => {
  withScene(fenceScene, ({ view, inspect, nodes, selectNodes }) => {
    const [first, last] = nodes(inspect());
    selectNodes(first!, last!);
    assert.deepEqual(
      projectDiagramOrInspectorSelection(view),
      rangeOf(FENCE_NOTE, CODE),
    );
  });
});

test("the lightbox with nothing selected refers to the whole fence", () => {
  withScene(fenceScene, ({ view, inspect }) => {
    inspect();
    assert.deepEqual(
      projectDiagramOrInspectorSelection(view),
      rangeOf(FENCE_NOTE, CODE),
    );
  });
});

test("a label selected in the note behind the lightbox is not what it refers to", () => {
  withScene(fenceScene, ({ view, inspect, nodes, selectNodes }) => {
    const behind = nodes(view.dom)[0]!;
    inspect();
    selectNodes(behind, behind);
    assert.deepEqual(
      projectDiagramOrInspectorSelection(view),
      rangeOf(FENCE_NOTE, CODE),
    );
  });
});

test("the same label in the note and in the lightbox maps to the same source", () => {
  withScene(fenceScene, ({ view, inspect, nodes, selectNodes }) => {
    const inNote = nodes(view.dom)[1]!;
    selectNodes(inNote, inNote);
    const expected = projectDiagramSelection(view);
    assert.ok(expected);
    const inLightbox = nodes(inspect())[1]!;
    selectNodes(inLightbox, inLightbox);
    assert.deepEqual(projectDiagramOrInspectorSelection(view), expected);
  });
});

test("closing the lightbox gives the note's own selection back", () => {
  withScene(fenceScene, ({ view, inspect }) => {
    const dialog = inspect();
    assert.deepEqual(
      projectDiagramOrInspectorSelection(view),
      rangeOf(FENCE_NOTE, CODE),
    );
    (
      dialog.querySelector("[aria-label='Close diagram']") as HTMLElement
    ).click();
    assert.equal(projectDiagramOrInspectorSelection(view), undefined);
  });
});

test("a diagram in a callout maps to its own fence, whole or by label", () => {
  const scene = calloutScene(OTHER_CODE);
  withScene(scene, ({ view, inspect, nodes, selectNodes }) => {
    const [intake, review] = nodes(inspect(0));
    selectNodes(intake!, review!);
    const whole = projectDiagramOrInspectorSelection(view)!;
    assert.equal(
      view.state.sliceDoc(whole.from, whole.to),
      CODE.replace("\n", "\n>"),
    );
    selectNodes(review!, review!);
    assert.deepEqual(
      projectDiagramOrInspectorSelection(view),
      rangeOf(scene.note, "Review the draft"),
    );
  });
});

test("the second diagram of a callout maps to the second fence", () => {
  const scene = calloutScene(OTHER_CODE);
  withScene(scene, ({ view, inspect, nodes, selectNodes }) => {
    const second = nodes(inspect(1))[1]!;
    selectNodes(second, second);
    assert.deepEqual(
      projectDiagramOrInspectorSelection(view),
      rangeOf(scene.note, "Second"),
    );
  });
});

test("two alike diagrams of a callout cannot be told apart, so none is taken", () => {
  withScene(calloutScene(CODE), ({ view, inspect }) => {
    inspect(1);
    const range = projectDiagramOrInspectorSelection(view)!;
    assert.equal(range.from, range.to);
  });
});

test("a diagram embedded in a callout is not the callout's own fence of the same text", () => {
  const note = `Before.\n\n> [!NOTE] Title\n> ![[Other]]\n>\n${quoted(CODE)}\n\nTail.`;
  withScene(
    {
      note,
      replaced: ["> [!NOTE]", "> ```"],
      build(document) {
        const callout = document.createElement("div");
        callout.append(embedWidget(document));
        return callout;
      },
    },
    ({ view, inspect }) => {
      inspect();
      const range = projectDiagramOrInspectorSelection(view)!;
      assert.equal(range.from, range.to);
    },
  );
});

test("an embedded note's diagram refers to nothing, not to the editor's own selection", () => {
  withScene(embedScene, ({ view, inspect }) => {
    view.dispatch({ selection: { anchor: 0, head: "Before.".length } });
    inspect();
    const range = projectDiagramOrInspectorSelection(view)!;
    assert.equal(range.from, range.to);
    // What a capture reads: the projection first, the editor's selection only
    // when there is none.
    const captured =
      projectedRange(
        {},
        () => undefined,
        () => projectDiagramOrInspectorSelection(view),
      ) ?? view.state.selection.main;
    assert.equal(captured.from, captured.to);
  });
});

test("a right-click in the lightbox offers the copy links, and nothing that edits the note", () => {
  withScene(fenceScene, ({ inspect, nodes, contextMenu }) => {
    const dialog = inspect();
    contextMenu(nodes(dialog)[0]!);
    const context = stamped(dialog)!;
    assert.equal(context.webviewSection, "diagramInspector");
    assert.equal(context["vscodian.markdown.hasSelection"], true);
  });
});

test("a callout's diagram gets the lightbox's menu too", () => {
  withScene(calloutScene(OTHER_CODE), ({ inspect, nodes, contextMenu }) => {
    const dialog = inspect(0);
    contextMenu(nodes(dialog)[0]!);
    assert.equal(stamped(dialog)?.webviewSection, "diagramInspector");
  });
});

test("an embedded note's diagram gets no menu context, so the menu offers neither link", () => {
  withScene(embedScene, ({ inspect, nodes, contextMenu }) => {
    const dialog = inspect();
    contextMenu(nodes(dialog)[0]!);
    assert.equal(stamped(dialog), undefined);
  });
});

test("a right-click outside the lightbox stamps nothing on it", () => {
  withScene(fenceScene, ({ view, inspect, contextMenu }) => {
    const dialog = inspect();
    contextMenu(view.dom);
    assert.equal(stamped(dialog), undefined);
  });
});
