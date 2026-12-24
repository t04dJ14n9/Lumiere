import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import { headingIndex } from "./model";
import { StickyScrollView, stickyMaxLines } from "./view";

class Element {
  className = "";
  title = "";
  type = "";
  hidden = false;
  removed = false;
  parent: Element | null = null;
  children: Element[] = [];
  attributes = new Map<string, string>();
  dataset: Record<string, string> = {};
  listeners = new Map<string, Array<(event?: unknown) => void>>();
  private _textContent = "";
  style = {
    top: "",
    left: "",
    width: "",
    values: new Map<string, string>(),
    setProperty(key: string, value: string) {
      this.values.set(key, value);
    },
  };
  constructor(
    readonly ownerDocument: { createElement(tag?: string): Element },
  ) {}
  get textContent() {
    return this.children.length > 0
      ? this.children.map((child) => child.textContent).join("")
      : this._textContent;
  }
  set textContent(value: string) {
    this._textContent = value;
    this.children = [];
  }
  append(...elements: Element[]) {
    for (const element of elements) {
      element.parent = this;
      this.children.push(element);
    }
  }
  replaceChildren(...elements: Element[]) {
    for (const child of this.children) {
      child.parent = null;
    }
    this.children = elements;
    for (const child of elements) {
      child.parent = this;
    }
  }
  setAttribute(key: string, value: string) {
    this.attributes.set(key, value);
  }
  removeAttribute(key: string) {
    this.attributes.delete(key);
    if (key === "title") {
      this.title = "";
    }
  }
  getAttribute(key: string) {
    return this.attributes.get(key);
  }
  addEventListener(event: string, listener: (event?: unknown) => void) {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
  }
  contains(node: Element) {
    let current: Element | null = node;
    while (current) {
      if (current === this) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }
  closest(selector: string): Element | null {
    if (
      selector === "button.mw-sticky-heading" &&
      this.className === "mw-sticky-heading"
    ) {
      return this;
    }
    return this.parent ? this.parent.closest(selector) : null;
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, bottom: 48, right: 800 };
  }
  remove() {
    this.removed = true;
  }
}

function fixture() {
  const document = { createElement: (): Element => new Element(document) };
  const dom = document.createElement();
  const pending = new Map<
    object,
    {
      read(): unknown;
      write(value: unknown): void;
    }
  >();
  const source =
    "# Root\n\nroot body\n## <script>Child</script>\n\nchild body\n# Next\n\nnext body";
  const wheel: number[][] = [];
  const view = {
    state: EditorState.create({
      doc: source,
      extensions: [headingIndex, stickyMaxLines.of(5)],
    }),
    dom: Object.assign(dom, {
      getBoundingClientRect: () => ({ top: 10, left: 5 }),
    }),
    scrollDOM: {
      getBoundingClientRect: () => ({ top: 42, left: 5, right: 805 }),
      clientTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollTop: 0,
      scrollBy: (x: number, y: number) => wheel.push([x, y]),
    },
    contentDOM: {
      getBoundingClientRect: () => ({ left: 70, right: 770 }),
    },
    defaultLineHeight: 24,
    documentTop: 42,
    visibleFrom: 0,
    lineBlockAtHeight(_height?: number) {
      return { from: view.visibleFrom };
    },
    /** What CodeMirror has measured: here, one block over every height. */
    get viewportLineBlocks() {
      return [{ from: view.visibleFrom, top: 0, bottom: Infinity }];
    },
    requestMeasure(request: {
      key: object;
      read(): unknown;
      write(value: unknown): void;
    }) {
      pending.set(request.key, request);
    },
  };
  const jumps: number[] = [];
  const chrome = new StickyScrollView(
    view as unknown as EditorView,
    (position) => jumps.push(position),
  );
  const flush = () => {
    const requests = [...pending.values()];
    pending.clear();
    for (const request of requests) {
      request.write(request.read());
    }
  };
  const scrollTo = (text: string) => {
    view.visibleFrom = view.state.doc.toString().indexOf(text);
    chrome.schedule();
    flush();
  };
  const click = (button: Element) => {
    let prevented = 0;
    let stopped = 0;
    for (const listener of f.dom.listeners.get("click") ?? []) {
      listener({
        target: button,
        clientY: 30,
        preventDefault: () => prevented++,
        stopPropagation: () => stopped++,
      });
    }
    return { prevented, stopped };
  };
  const f = {
    view,
    chrome,
    dom: dom.children[0]!,
    jumps,
    flush,
    scrollTo,
    wheel,
    click,
  };
  return f;
}

function pinRows(dom: Element) {
  return dom.children.map((button) => ({
    line: button.children[0]?.textContent,
    label: button.children[1]?.textContent,
    classNames: button.children.map((child) => child.className),
  }));
}

test("overlay is empty at the top, pins ancestors while scrolling and replaces the next section", () => {
  const f = fixture();
  f.flush();
  assert.equal(f.dom.hidden, true);
  f.scrollTo("root body");
  assert.equal(f.dom.hidden, false);
  assert.deepEqual(pinRows(f.dom), [
    {
      line: "1",
      label: "Root",
      classNames: ["mw-sticky-line", "mw-sticky-label"],
    },
  ]);
  const root = f.dom.children[0];
  f.scrollTo("root body");
  assert.equal(
    f.dom.children[0],
    root,
    "ordinary scroll preserves keyboard focus",
  );
  f.scrollTo("child body");
  assert.deepEqual(pinRows(f.dom), [
    {
      line: "1",
      label: "Root",
      classNames: ["mw-sticky-line", "mw-sticky-label"],
    },
    {
      line: "4",
      label: "Child",
      classNames: ["mw-sticky-line", "mw-sticky-label"],
    },
  ]);
  assert.equal(f.chrome.height, 48);
  assert.equal(f.dom.style.top, "32px", "find panels remain above the overlay");
  assert.equal(f.dom.style.width, "800px");
  assert.equal(f.dom.style.values.get("--sticky-inset"), "65px");
  f.scrollTo("# Next");
  assert.equal(f.dom.hidden, true);
  f.scrollTo("next body");
  assert.deepEqual(pinRows(f.dom), [
    {
      line: "7",
      label: "Next",
      classNames: ["mw-sticky-line", "mw-sticky-label"],
    },
  ]);
});

test("each pinned row keeps its own tooltip and navigates to its own heading", () => {
  const f = fixture();
  f.scrollTo("child body");
  const [root, child] = f.dom.children;
  assert.equal(root!.type, "button");
  assert.equal(child!.type, "button");
  assert.equal(root!.title, "Go to heading: Root");
  assert.equal(child!.title, "Go to heading: Child");
  assert.equal(root!.dataset.line, "1");
  assert.equal(child!.dataset.line, "4");
  assert.equal(root!.children[0]?.className, "mw-sticky-line");
  assert.equal(root!.children[0]?.textContent, "1");
  assert.equal(child!.children[0]?.textContent, "4");
  assert.equal(
    root!.dataset.from,
    String(f.view.state.doc.toString().indexOf("# Root")),
  );
  assert.equal(
    child!.dataset.from,
    String(f.view.state.doc.toString().indexOf("##")),
  );
  f.click(child!);
  assert.deepEqual(f.jumps, [f.view.state.doc.toString().indexOf("##")]);
  f.click(root!);
  assert.deepEqual(f.jumps, [
    f.view.state.doc.toString().indexOf("##"),
    f.view.state.doc.toString().indexOf("# Root"),
  ]);
});

test("plain heading buttons navigate and the row budget adapts to a small pane", () => {
  const f = fixture();
  f.scrollTo("child body");
  const button = f.dom.children[1]!;
  assert.equal(button.type, "button");
  f.click(button);
  assert.deepEqual(f.jumps, [f.view.state.doc.toString().indexOf("##")]);
  f.view.scrollDOM.clientHeight = 100;
  f.chrome.schedule();
  f.flush();
  assert.deepEqual(pinRows(f.dom), [
    {
      line: "4",
      label: "Child",
      classNames: ["mw-sticky-line", "mw-sticky-label"],
    },
  ]);
  assert.equal(f.chrome.height, 24);
});

test("document changes hide stale buttons until measurement and teardown cancels pending reads", () => {
  const f = fixture();
  f.scrollTo("child body");
  f.view.state = f.view.state.update({
    changes: {
      from: 0,
      to: f.view.state.doc.length,
      insert: "plain",
    },
  }).state;
  f.chrome.update({ docChanged: true } as ViewUpdate);
  assert.equal(f.dom.hidden, true);
  assert.equal(f.chrome.height, 0);
  f.chrome.destroy();
  // Disposal removes the state field before an already queued measurement runs.
  f.view.state = EditorState.create({ doc: "plain" });
  assert.doesNotThrow(f.flush);
  assert.equal(f.dom.removed, true);
});

test("wheel input over pinned rows scrolls the note with pixel, line and page units", () => {
  const f = fixture();
  f.scrollTo("root body");
  let prevented = 0;
  const event = {
    deltaX: 1,
    deltaY: 2,
    deltaMode: 0,
    ctrlKey: false,
    preventDefault: () => prevented++,
  };
  for (const deltaMode of [0, 1, 2]) {
    for (const listener of f.dom.listeners.get("wheel") ?? []) {
      listener({ ...event, deltaMode });
    }
  }
  assert.deepEqual(f.wheel, [
    [1, 2],
    [24, 48],
    [600, 1200],
  ]);
  for (const listener of f.dom.listeners.get("wheel") ?? []) {
    listener({ ...event, ctrlKey: true });
  }
  assert.equal(prevented, 3, "Ctrl+wheel keeps the browser's zoom gesture");
  assert.equal(f.wheel.length, 3);
});

test("a wheel the axis lock already took is not scrolled again", () => {
  const f = fixture();
  f.scrollTo("root body");
  let prevented = 0;
  for (const listener of f.dom.listeners.get("wheel") ?? []) {
    listener({
      deltaX: 3,
      deltaY: 40,
      deltaMode: 0,
      ctrlKey: false,
      defaultPrevented: true,
      preventDefault: () => prevented++,
    });
  }
  assert.deepEqual(f.wheel, []);
  assert.equal(prevented, 0);
});

test("measurement probes below the sticky chrome height, not the hidden lines under it", () => {
  const f = fixture();
  f.scrollTo("child body");
  assert.equal(f.chrome.height, 48);
  const probed: number[] = [];
  f.view.lineBlockAtHeight = (height: number) => {
    probed.push(height);
    return { from: f.view.visibleFrom };
  };
  f.chrome.schedule();
  f.flush();
  // Iterates from height 0 up to the pinned row count * line height (48).
  assert.deepEqual(probed, [0, 48]);
});

test("a scroll during the same measuring, such as CodeMirror's anchoring, redraws the pins before paint", async () => {
  const f = fixture();
  f.scrollTo("root body");
  assert.deepEqual(
    pinRows(f.dom).map((row) => row.label),
    ["Root"],
  );
  // An image above grows and has pushed the view into "Child"'s section
  // when the bar measures; CodeMirror's anchoring then scrolls back up to
  // "Root"'s body in the same measuring, with no update to say so.
  f.view.visibleFrom = f.view.state.doc.toString().indexOf("child body");
  f.chrome.schedule();
  f.flush();
  assert.deepEqual(
    pinRows(f.dom).map((row) => row.label),
    ["Root", "Child"],
  );
  f.view.visibleFrom = f.view.state.doc.toString().indexOf("root body");
  f.view.scrollDOM.scrollTop -= 700;
  await microtasks();
  assert.deepEqual(
    pinRows(f.dom).map((row) => row.label),
    ["Root"],
    "drawn again for where the view is now",
  );

  // Without a scroll in between, nothing is measured again.
  let probed = 0;
  const lineBlockAtHeight = f.view.lineBlockAtHeight.bind(f.view);
  f.view.lineBlockAtHeight = (height?: number) => {
    probed++;
    return lineBlockAtHeight(height);
  };
  f.chrome.schedule();
  f.flush();
  const afterMeasure = probed;
  await microtasks();
  assert.equal(probed, afterMeasure);
});

test("the redraw after an anchoring scroll reads only what CodeMirror has measured", async () => {
  const f = fixture();
  f.scrollTo("root body");
  f.view.visibleFrom = f.view.state.doc.toString().indexOf("child body");
  f.chrome.schedule();
  f.flush();
  // lineBlockAtHeight runs CodeMirror's pending measuring at once: from
  // here it could record an anchoring scroll before a held jump settles,
  // and the jump would let go.
  let flushing = 0;
  const lineBlockAtHeight = f.view.lineBlockAtHeight.bind(f.view);
  f.view.lineBlockAtHeight = (height?: number) => {
    flushing++;
    return lineBlockAtHeight(height);
  };
  f.view.visibleFrom = f.view.state.doc.toString().indexOf("root body");
  f.view.scrollDOM.scrollTop -= 700;
  await microtasks();
  assert.equal(flushing, 0);
  assert.deepEqual(
    pinRows(f.dom).map((row) => row.label),
    ["Root"],
  );
});

test("an anchoring scroll the held jump puts back before the redraw leaves the bar as measured", async () => {
  const f = fixture();
  const at = (text: string) => f.view.state.doc.toString().indexOf(text);
  f.scrollTo("root body");
  f.chrome.schedule();
  f.flush();
  assert.deepEqual(
    pinRows(f.dom).map((row) => row.label),
    ["Root"],
  );
  // CodeMirror anchors the view into "Child"'s section in the same
  // measuring; the held jump, a plugin after this one, puts it back in a
  // microtask of its own.
  const measured = f.view.scrollDOM.scrollTop;
  f.view.visibleFrom = at("child body");
  f.view.scrollDOM.scrollTop = measured + 700;
  queueMicrotask(() => {
    f.view.visibleFrom = at("root body");
    f.view.scrollDOM.scrollTop = measured;
  });
  for (let i = 0; i < 4; i++) {
    await microtasks();
  }
  assert.deepEqual(
    pinRows(f.dom).map((row) => row.label),
    ["Root"],
    "not left drawn for where the view only passed through",
  );
});

/** The redraw runs two microtasks after a measuring writes, still before paint. */
async function microtasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

test("heightAt is what the bar will measure once a position is the first line below it", () => {
  const f = fixture();
  const source = f.view.state.doc.toString();
  assert.equal(f.chrome.heightAt(source.indexOf("# Root")), 0, "no parent");
  assert.equal(
    f.chrome.heightAt(source.indexOf("## <script>")),
    24,
    "the heading itself is not pinned over itself",
  );
  assert.equal(f.chrome.heightAt(source.indexOf("child body") + 3), 48);
  assert.equal(f.chrome.heightAt(source.indexOf("# Next")), 0);
  // Where the bar already is does not matter.
  f.scrollTo("child body");
  assert.equal(f.chrome.heightAt(source.indexOf("# Next")), 0);
  // A small pane shows fewer rows.
  f.view.scrollDOM.clientHeight = 100;
  assert.equal(f.chrome.heightAt(source.indexOf("child body")), 24);
});

test("heightAt counts the bar's border, which the page measures with it", () => {
  const f = fixture();
  (f.dom.ownerDocument as { defaultView?: unknown }).defaultView = {
    getComputedStyle: () => ({ borderBottomWidth: "1px" }),
  };
  const source = f.view.state.doc.toString();
  assert.equal(f.chrome.heightAt(source.indexOf("child body")), 49);
  assert.equal(
    f.chrome.heightAt(source.indexOf("# Root")),
    0,
    "no bar, no border",
  );
});

test("a parent with only a sliver left above the bar's place is pinned", () => {
  const f = fixture();
  const child = f.view.state.doc.toString().indexOf("## <script>");
  // A jump to Child leaves a row and the bar's border above it: the blank line
  // and the last pixel of the line before.
  const blocks = [
    { from: 0, bottom: 1.06 },
    { from: child - 1, bottom: 25.06 },
    { from: child, bottom: 70 },
  ];
  f.view.lineBlockAtHeight = (height = 0) =>
    blocks.find((block) => height <= block.bottom)!;
  f.chrome.schedule();
  f.flush();
  assert.deepEqual(
    pinRows(f.dom).map((row) => row.label),
    ["Root"],
  );
});
