import test from "node:test";
import assert from "node:assert/strict";
import type { EditorView } from "@codemirror/view";
import { withDom } from "../../../test/support/jsdom-globals";
import { WheelZoomAnchor } from "./wheel-zoom-anchor";

test("coalesced wheel ticks keep both coordinates through a clamp, reflow and CM's own scroll correction", (t) => {
  withDom("", ({ document }) => {
    const pane = document.createElement("div");
    const host = document.createElement("div");
    const image = document.createElement("img");
    document.body.append(pane);
    pane.className = "cm-scroller";
    pane.append(host);
    host.append(image);
    let width = 1000;
    let height = 800;
    let top = 200;
    let left = 700;
    const scaleX = 1.25;
    const scaleY = 1.5;
    pane.scrollTop = 300;
    Object.defineProperty(host, "scrollLeft", {
      get: () => left,
      set: (x: number) => (left = Math.max(0, Math.min(x, width - 300))),
    });
    let reads = 0;
    image.getBoundingClientRect = () => {
      reads++;
      return {
        left: -left * scaleX,
        top: (top - pane.scrollTop) * scaleY,
        width: width * scaleX,
        height: height * scaleY,
      } as DOMRect;
    };
    type Measure = { key: unknown; read(): unknown; write(box: unknown): void };
    const requests = new Map<unknown, Measure>();
    const editor = {
      scaleX,
      scaleY,
      requestMeasure: (m: Measure) => requests.set(m.key, m),
    } as unknown as EditorView;
    const writes: VoidFunction[] = [];
    t.mock.method(globalThis, "queueMicrotask", (fn: VoidFunction) =>
      writes.push(fn),
    );
    const anchor = new WheelZoomAnchor(
      { element: image, scroller: host },
      editor,
    );

    // At the right edge, looking 90% across and 37.5% down the image.
    const point = { x: 200 * scaleX, y: 200 * scaleY };
    anchor.beforeZoom(point, 0.8, () => true)();
    anchor.beforeZoom(point, 0.875, () => true)();
    assert.equal(reads, 1, "neither tick forces a second layout");
    assert.equal(requests.size, 1);
    // The browser has already clamped scrollLeft. Inline reflow moved the
    // image down and its natural aspect replaced an authored width × height.
    width = 700;
    height = 490;
    top = 260;
    host.scrollLeft = left;
    assert.equal(left, 400);
    const measure = [...requests.values()][0]!;
    measure.write(measure.read());
    pane.scrollTop = 344; // CM's own anchor acts after requestMeasure writes.
    writes.shift()!();
    assert.equal(left, 400, "no second subtraction from a clamped offset");
    assert.equal(pane.scrollTop, 243.75);
    assert.equal(reads, 2, "one settled drawing for both ticks");

    // The clamp really moved the point under the pointer. The next tick
    // must use that new point, not carry forward an unreachable offset.
    anchor.beforeZoom(point, 2, () => true)();
    width *= 2;
    height *= 2;
    const grown = [...requests.values()][0]!;
    grown.write(grown.read());
    writes.shift()!();
    assert.equal(left, 1000);
    assert.equal(pane.scrollTop, 427.5);
  });
});

test("a surface without geometry does not move the note; axes that fit never accumulate scroll debt", () => {
  withDom("", ({ document }) => {
    const pane = document.createElement("div");
    const host = document.createElement("div");
    const image = document.createElement("img");
    pane.className = "cm-scroller";
    pane.append(host);
    host.append(image);
    let size = 0;
    let top = 0;
    let left = 0;
    const clamp = (n: number) => Math.max(0, Math.min(n, size - 300));
    Object.defineProperty(host, "scrollLeft", {
      get: () => left,
      set: (x: number) => (left = clamp(x)),
    });
    Object.defineProperty(pane, "scrollTop", {
      get: () => top,
      set: (y: number) => (top = clamp(y)),
    });
    image.getBoundingClientRect = () =>
      ({ left: -left, top: -top, width: size, height: size }) as DOMRect;
    const anchor = new WheelZoomAnchor(
      { element: image, scroller: host },
      null,
    );
    const tick = () => anchor.beforeZoom({ x: 40, y: 80 }, 2, () => true);
    tick()(); // Not loaded yet.
    size = 100;
    const fits = tick();
    size = 200;
    fits();
    assert.deepEqual([left, top], [0, 0]);
    const overflows = tick();
    size = 400;
    overflows();
    assert.deepEqual([left, top], [40, 80]);
  });
});
