import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { EditorState } from "@codemirror/state";
import { BlockType, type BlockInfo, type ViewUpdate } from "@codemirror/view";
import {
  caretPlaced,
  editorFocus,
  setEditorFocus,
} from "../../webview/ui/editor-focus";
import {
  holdBelow,
  keepTextBelowStill,
  type MeasuredView,
} from "./keep-below-still";

interface Block {
  from: number;
  to?: number;
  height: number;
  type: BlockType | readonly BlockInfo[];
}

function note(
  blocks: readonly Block[],
  scrollTop: number,
  clientHeight = 800,
  scaleY = 1,
): MeasuredView {
  let top = 0;
  const laid = blocks.map((block) => {
    const info = {
      from: block.from,
      to: block.to ?? block.from + 1,
      top,
      height: block.height,
      type: block.type,
    } as unknown as BlockInfo;
    top += block.height;
    return info;
  });
  return {
    documentTop: -scrollTop * scaleY,
    scaleY,
    scrollDOM: {
      clientHeight,
      getBoundingClientRect: () => ({ top: 0 }) as DOMRect,
    } as HTMLElement,
    lineBlockAt: (pos) =>
      laid.find((block) => block.from <= pos && pos <= block.to) ?? laid[0]!,
    lineBlockAtHeight: (height) =>
      laid.find((block) => block.top + block.height >= height) ??
      laid[laid.length - 1]!,
  };
}

const text = (from: number, height: number, to?: number): Block => ({
  from,
  ...(to === undefined ? {} : { to }),
  height,
  type: BlockType.Text,
});
const diagram = (from: number, height: number, to?: number): Block => ({
  from,
  ...(to === undefined ? {} : { to }),
  height,
  type: BlockType.WidgetRange,
});

describe("holdBelow", () => {
  it("scrolls by the delta when a rendered block straddling the top edge changes height", () => {
    const before = note([text(0, 100), diagram(10, 900), text(20, 400)], 500);
    const first = holdBelow(before, undefined);
    assert.deepEqual(first, {
      scroll: 0,
      now: { from: 10, to: 11, height: 900 },
    });

    const after = note([text(0, 100), diagram(10, 620), text(20, 400)], 500);
    const second = holdBelow(after, first.now);
    assert.deepEqual(second, {
      scroll: -280,
      now: { from: 10, to: 11, height: 620 },
    });
  });

  it("leaves plain text and blocks taller than the pane to CodeMirror", () => {
    const plain = note([text(0, 900), text(10, 400)], 500);
    assert.equal(holdBelow(plain, undefined).now, undefined);

    const tallerThanPane = note([diagram(0, 1500), text(10, 400)], 200, 800);
    assert.equal(holdBelow(tallerThanPane, undefined).now, undefined);
  });

  it("does not jump upward when a top-straddling rendered block unfolds into source lines", () => {
    const before = note(
      [text(0, 100, 9), diagram(10, 900, 50), text(51, 400, 80)],
      500,
    );
    const first = holdBelow(before, undefined);
    assert.deepEqual(first, {
      scroll: 0,
      now: { from: 10, to: 50, height: 900 },
    });

    // Unfolding replaces the single WidgetRange [10..50] with individual text lines.
    const unfolded = note(
      [
        text(0, 100, 9),
        text(10, 24, 20),
        text(21, 24, 30),
        text(31, 24, 50),
        text(51, 400, 80),
      ],
      500,
    );
    const second = holdBelow(unfolded, first.now);
    assert.equal(second.scroll, 0);
    assert.equal(second.now, undefined);
  });

  it("does not jump when a rendered block's span changes or becomes a composite block", () => {
    const before = note(
      [text(0, 100, 9), diagram(10, 900, 50), text(51, 400, 80)],
      500,
    );
    const first = holdBelow(before, undefined);

    const differentSpan = note(
      [text(0, 100, 9), diagram(10, 24, 20), text(51, 400, 80)],
      500,
    );
    assert.equal(holdBelow(differentSpan, first.now).scroll, 0);

    const composite = note(
      [
        text(0, 100, 9),
        { from: 10, to: 50, height: 24, type: [] },
        text(51, 400, 80),
      ],
      500,
    );
    assert.equal(holdBelow(composite, first.now).scroll, 0);
  });

  it("divides the top-edge offset by view.scaleY when the editor is scaled", () => {
    const scaledBefore = note(
      [text(0, 100, 9), diagram(10, 900, 50), text(51, 400, 80)],
      500,
      800,
      2,
    );
    const first = holdBelow(scaledBefore, undefined);
    assert.deepEqual(first, {
      scroll: 0,
      now: { from: 10, to: 50, height: 900 },
    });

    const scaledAfter = note(
      [text(0, 100, 9), diagram(10, 620, 50), text(51, 400, 80)],
      500,
      800,
      2,
    );
    const second = holdBelow(scaledAfter, first.now);
    assert.deepEqual(second, {
      scroll: -280,
      now: { from: 10, to: 50, height: 620 },
    });
  });
});

/**
 * The plugin on a stand-in editor: a 200 px line, then a rendered block that
 * straddles the top of the pane, whose height a test sets. Frames and
 * CodeMirror's measures run when the test says.
 */
function mounted() {
  let height = 400;
  const frames = new Map<number, () => void>();
  const measures = new Map<unknown, () => void>();
  let lastFrame = 0;
  const window = {
    requestAnimationFrame: (run: () => void) => {
      frames.set(++lastFrame, run);
      return lastFrame;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  };
  const scrollDOM = {
    scrollTop: 300,
    clientHeight: 800,
    getBoundingClientRect: () => ({ top: 0 }) as DOMRect,
    addEventListener() {},
    removeEventListener() {},
  };
  const laid = () =>
    note([text(0, 200, 9), diagram(10, height, 50), text(51, 900, 80)], 0);
  const view = {
    scrollDOM,
    scaleY: 1,
    get documentTop() {
      return -scrollDOM.scrollTop;
    },
    lineBlockAt: (pos: number) => laid().lineBlockAt(pos),
    lineBlockAtHeight: (at: number) => laid().lineBlockAtHeight(at),
    dom: { ownerDocument: { defaultView: window } },
    requestMeasure(request: {
      key: unknown;
      read: (view: unknown) => unknown;
      write: (value: unknown, view: unknown) => void;
    }) {
      measures.set(request.key, () => request.write(request.read(view), view));
    },
  };
  const run = (queue: Map<unknown, () => void>) => {
    const queued = [...queue.values()];
    queue.clear();
    queued.forEach((callback) => callback());
  };
  /** One frame: its callbacks, then the editor's measure. */
  const frame = () => {
    run(frames);
    run(measures);
  };
  const plugin = (
    keepTextBelowStill(() => false) as unknown as {
      create(view: unknown): { update(update: ViewUpdate): void };
    }
  ).create(view);
  frame();
  const created = EditorState.create({
    doc: "x".repeat(80),
    selection: { anchor: 20 },
    extensions: [editorFocus, caretPlaced],
  });
  let state = created.update({
    effects: setEditorFocus.of(true),
    selection: { anchor: 20 },
  }).state;
  const update = (next: EditorState, heightChanged: boolean) => {
    plugin.update({
      startState: state,
      state: next,
      docChanged: false,
      heightChanged,
      geometryChanged: false,
      viewportChanged: false,
    } as unknown as ViewUpdate);
    state = next;
  };
  return {
    scrollDOM,
    frame,
    resize(to: number) {
      height = to;
      update(state, true);
      frame();
    },
    blur(estimate: number) {
      height = estimate;
      update(state.update({ effects: setEditorFocus.of(false) }).state, true);
      frame();
    },
  };
}

describe("keepTextBelowStill", () => {
  it("holds the text below a block straddling the top edge as it grows", () => {
    const editor = mounted();
    editor.resize(500);
    assert.equal(editor.scrollDOM.scrollTop, 400);
  });

  it("leaves a block a change of focus draws anew to CodeMirror while it settles", () => {
    const editor = mounted();
    editor.blur(150);
    editor.resize(400);
    assert.equal(editor.scrollDOM.scrollTop, 300);
  });

  it("holds it still again once it has settled", () => {
    const editor = mounted();
    editor.blur(400);
    editor.frame();
    editor.frame();
    editor.resize(500);
    assert.equal(editor.scrollDOM.scrollTop, 400);
  });
});
