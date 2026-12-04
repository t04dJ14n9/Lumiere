import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { withDom, type DomWindow } from "../../../test/support/jsdom-globals";
import { ZoomStore } from "../../shared/zoom-store";
import { bindZoom, type ZoomSurface } from "./zoom-binding";
import { createZoomControls } from "./zoom-controls";

/** A surface that records what it was asked to draw, and every read of its layout. */
function fakeSurface(window: DomWindow, fitsAt = 100) {
  const element = window.document.createElement("div");
  const scroller = window.document.createElement("div");
  const log = {
    applied: [] as number[],
    fromUser: [] as boolean[],
    reads: 0,
  };
  element.getBoundingClientRect = () => {
    log.reads++;
    return { left: 0, top: 0, width: 400, height: 200 } as DOMRect;
  };
  const surface: ZoomSurface = {
    apply: (percent, fromUser) => {
      log.applied.push(percent);
      log.fromUser.push(fromUser);
    },
    fit: () => fitsAt,
    element,
    scroller,
  };
  return { surface, log, scroller };
}

function setup(
  window: DomWindow,
  options: { key?: string; fitsAt?: number } = {},
) {
  const store = new ZoomStore();
  const key = options.key ?? "graph TD";
  const { surface, log, scroller } = fakeSurface(window, options.fitsAt);
  const controls = createZoomControls(window.document, store.zoomOf(key));
  const lifetime = new AbortController();
  const measured: string[] = [];
  const wheel = bindZoom({
    store,
    key,
    surface,
    controls,
    measure: () => measured.push("measure"),
    signal: lifetime.signal,
  });
  const press = (action: string) =>
    controls.element
      .querySelector<HTMLElement>(`[data-zoom="${action}"]`)!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  const label = () =>
    controls.element.querySelector<HTMLElement>("[data-zoom=reset]")!.dataset
      .zoomLabel;
  return {
    store,
    key,
    surface,
    log,
    scroller,
    controls,
    wheel,
    press,
    label,
    lifetime,
    measured,
  };
}

test("at 100 % nothing is drawn, read or measured", () => {
  withDom("", (window) => {
    const { log, measured } = setup(window);
    assert.deepEqual(log.applied, []);
    assert.equal(log.reads, 0);
    assert.deepEqual(measured, []);
  });
});

test("zooming inside a mounted CM widget dirties its line heights even after its reserve is gone", () => {
  withDom("", (window) => {
    const { surface, press } = setup(window);
    class Diagram extends WidgetType {
      toDOM() {
        return surface.scroller as HTMLElement;
      }
    }
    surface.scroller.append(surface.element);
    window.requestAnimationFrame = () => 1;
    window.cancelAnimationFrame = () => {};
    const original = globalThis.MutationObserver;
    globalThis.MutationObserver = window.MutationObserver;
    let view: EditorView | undefined;
    try {
      view = new EditorView({
        state: EditorState.create({
          doc: "fence\nfirst line below",
          extensions: EditorView.decorations.of(
            Decoration.set([
              Decoration.replace({ widget: new Diagram(), block: true }).range(
                0,
                5,
              ),
            ]),
          ),
        }),
        parent: window.document.body,
      });
      // In a short note .cm-content is still as tall as the pane. CM's
      // normal measure won't call measureVisibleLineHeights without this flag.
      const { viewState } = view as unknown as {
        viewState: { mustMeasureContent: boolean };
      };
      viewState.mustMeasureContent = false;
      press("out");
      assert.equal(viewState.mustMeasureContent, true);
    } finally {
      view?.destroy();
      globalThis.MutationObserver = original;
    }
  });
});

test("a zoom the key already has is drawn as the controls are bound, without measuring", () => {
  withDom("", (window) => {
    const store = new ZoomStore();
    store.set("graph TD", 150);
    const { surface, log } = fakeSurface(window);
    const controls = createZoomControls(
      window.document,
      store.zoomOf("graph TD"),
    );
    const measured: string[] = [];
    bindZoom({
      store,
      key: "graph TD",
      surface,
      controls,
      measure: () => measured.push("measure"),
      signal: new AbortController().signal,
    });
    assert.deepEqual(log.applied, [150]);
    assert.equal(log.reads, 0);
    assert.deepEqual(measured, []);
  });
});

test("+ and − step through the list from the current zoom, and the buttons show it", () => {
  withDom("", (window) => {
    const { press, label, store, key, log, measured } = setup(window);
    press("in");
    assert.equal(store.zoomOf(key), 110);
    assert.equal(label(), "110%");
    press("out");
    press("out");
    assert.equal(store.zoomOf(key), 90);
    assert.equal(label(), "90%");
    // Back at 100 % the surface is told, so it can put the page back as it was.
    assert.deepEqual(log.applied, [110, 100, 90]);
    assert.equal(measured.length, 3);
  });
});

test("the zoom button resets to the default, and forgets the zoom", () => {
  withDom("", (window) => {
    const { press, store, key, label } = setup(window);
    store.setDefault(150);
    press("in");
    assert.equal(store.zoomOf(key), 175);
    press("reset");
    assert.equal(store.zoomOf(key), 150);
    assert.equal(label(), "150%");
    store.setDefault(75);
    assert.equal(store.zoomOf(key), 75);
  });
});

test("Fit takes the zoom the surface says fits; Fit when it fits sets 100 %", () => {
  withDom("", (window) => {
    const wide = setup(window, { fitsAt: 46.66 });
    wide.press("fit");
    assert.equal(wide.store.zoomOf(wide.key), 46.66);
    assert.equal(wide.label(), "47%");
    const narrow = setup(window, { fitsAt: 100 });
    narrow.press("in");
    narrow.press("fit");
    assert.equal(narrow.store.zoomOf(narrow.key), 100);
  });
});

test("a click on a button does not reach the note", () => {
  withDom("", (window) => {
    const { controls } = setup(window);
    window.document.body.append(controls.element);
    let reached = 0;
    window.document.body.addEventListener("click", () => reached++);
    controls.element
      .querySelector("[data-zoom=in]")!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    assert.equal(reached, 0);
  });
});

test("a twin with the same key follows, and one with another key does not", () => {
  withDom("", (window) => {
    const store = new ZoomStore();
    const bind = (key: string) => {
      const { surface, log } = fakeSurface(window);
      bindZoom({
        store,
        key,
        surface,
        controls: createZoomControls(window.document, store.zoomOf(key)),
        measure: () => {},
        signal: new AbortController().signal,
      });
      return log;
    };
    const first = bind("a");
    const twin = bind("a");
    const other = bind("b");
    store.set("a", 200);
    assert.deepEqual(first.applied, [200]);
    assert.deepEqual(twin.applied, [200]);
    assert.deepEqual(other.applied, []);
  });
});

test("after its lifetime ends a binding no longer follows its key or its buttons", () => {
  withDom("", (window) => {
    const { lifetime, store, key, log, press } = setup(window);
    lifetime.abort();
    store.set(key, 200);
    press("in");
    assert.deepEqual(log.applied, []);
  });
});

test("wheel ticks in one gesture share geometry, and the next gesture starts from the new layout", () => {
  withDom("", (window) => {
    const { wheel, store, key, log, scroller, surface } = setup(window);
    const pane = window.document.createElement("div");
    pane.className = "cm-scroller";
    pane.append(scroller);
    scroller.append(surface.element);
    const tick = (timeStamp: number) =>
      wheel({
        deltaY: -100,
        deltaMode: 0,
        clientX: 100,
        clientY: 200,
        timeStamp,
      } as WheelEvent);
    tick(10);
    assert.equal(store.zoomOf(key), 116.18);
    assert.deepEqual(log.applied, [116.18]);
    assert.ok(Math.abs(scroller.scrollLeft - 16.18) < 0.01);
    assert.ok(Math.abs(pane.scrollTop - 32.36) < 0.01);
    tick(20);
    tick(30);
    assert.equal(log.reads, 1);
    tick(400);
    assert.equal(log.reads, 2);
  });
});

test("a wheel at the end of the range changes nothing and reads nothing", () => {
  withDom("", (window) => {
    const { wheel, store, key, log } = setup(window);
    store.set(key, 400);
    log.applied.length = 0;
    wheel({ deltaY: -100, deltaMode: 0, clientX: 0 } as unknown as WheelEvent);
    assert.deepEqual(log.applied, []);
    assert.equal(log.reads, 0);
  });
});

test("only a change the reader makes is marked as theirs: drawing the note, with a zoom kept, is not", () => {
  withDom("", (window) => {
    const store = new ZoomStore();
    store.set("graph TD", 150);
    const { surface, log } = fakeSurface(window);
    bindZoom({
      store,
      key: "graph TD",
      surface,
      controls: createZoomControls(window.document, 150),
      measure: () => {},
      signal: new AbortController().signal,
    });
    store.set("graph TD", 200);
    assert.deepEqual(log.applied, [150, 200]);
    assert.deepEqual(log.fromUser, [false, true]);
  });
});
