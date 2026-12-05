import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { withDom, type DomWindow } from "../../../test/support/jsdom-globals";
import { ZoomStore } from "../../shared/zoom-store";
import { ZoomWheel } from "../../webview/ui/zoom-wheel";
import { bindDiagramZoom } from "./diagram-zoom";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "diagrams.css"),
  "utf8",
);

/** A flowchart: Mermaid gives it a width in pixels. */
const FLOWCHART = `<svg width="1200" height="300" viewBox="0 0 1200 300" style="background-color: white"></svg>`;
/** A Gantt chart: it fills the column up to the max-width Mermaid sets inline. */
const GANTT = `<svg width="100%" viewBox="0 0 713 300" style="max-width: 713px;"></svg>`;

const shell = (svg: string) =>
  `<section class="hybrid-block hybrid-diagram"><div><pre data-fence="mermaid">${svg}</pre></div></section>`;

/** Bind a diagram's zoom the way the plugin does. */
function bind(
  window: DomWindow,
  options: { store?: ZoomStore; source?: string; svg?: string } = {},
) {
  const store = options.store ?? new ZoomStore();
  const source = options.source ?? "graph TD\n  A --> B";
  const wrap = window.document.createElement("div");
  wrap.innerHTML = shell(options.svg ?? FLOWCHART);
  window.document.body.append(wrap);
  const host = wrap.querySelector("pre") as HTMLElement;
  const svg = host.querySelector("svg") as unknown as SVGElement;
  const block = wrap.querySelector(".hybrid-diagram") as HTMLElement;
  const reads = { count: 0 };
  svg.getBoundingClientRect = () => {
    reads.count++;
    return { left: 0, width: 0 } as DOMRect;
  };
  Object.defineProperty(host, "clientWidth", {
    get: () => {
      reads.count++;
      return 700;
    },
  });
  const lifetime = new AbortController();
  const measured: string[] = [];
  const wheel = new ZoomWheel();
  bindDiagramZoom({
    host,
    source,
    store,
    wheel,
    measure: () => measured.push("measure"),
    signal: lifetime.signal,
  });
  const press = (action: string) =>
    block
      .querySelector<HTMLElement>(`[data-zoom="${action}"]`)!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  return { store, host, svg, block, reads, lifetime, measured, press, wheel };
}

const label = (block: HTMLElement) =>
  block.querySelector<HTMLElement>("[data-zoom=reset]")?.dataset.zoomLabel;

test("at 100 % the diagram is not touched and the layout is not read", () => {
  withDom("", (window) => {
    const { svg, reads } = bind(window, { svg: GANTT });
    assert.equal(svg.getAttribute("style"), "max-width: 713px;");
    assert.equal(reads.count, 0);
  });
});

test("the buttons join the block's chrome and read the zoom", () => {
  withDom("", (window) => {
    const { block } = bind(window);
    assert.equal(block.querySelectorAll(".mw-zoom").length, 1);
    assert.equal(block.querySelector(".mw-zoom")?.parentElement, block);
    assert.equal(label(block), "100%");
  });
});

test("a diagram drawn outside a note's block gets no zoom", () => {
  withDom(
    "<pre data-fence='mermaid'><svg width='400'></svg></pre>",
    (window) => {
      const host = window.document.querySelector("pre") as HTMLElement;
      bindDiagramZoom({
        host,
        source: "graph TD",
        store: new ZoomStore(),
        wheel: new ZoomWheel(),
        measure: () => {},
        signal: new AbortController().signal,
      });
      assert.equal(window.document.querySelector(".mw-zoom"), null);
      assert.equal(host.querySelector("svg")!.getAttribute("style"), null);
    },
  );
});

test("a zoom changes the layout width, not a transform, and the diagram's height follows", () => {
  withDom("", (window) => {
    const { svg, press, block, measured } = bind(window);
    press("in");
    assert.equal(svg.style.width, "1320px");
    assert.equal(svg.style.transform, "");
    assert.equal(label(block), "110%");
    // The note measures again for the block's new height.
    assert.deepEqual(measured, ["measure"]);
  });
});

test("a zoom keeps the style Mermaid set, and going back to 100 % restores it exactly", () => {
  withDom("", (window) => {
    const { svg, press } = bind(window);
    press("in");
    press("out");
    assert.equal(svg.style.width, "");
    assert.equal(svg.getAttribute("style"), "background-color: white;");
  });
});

test("a diagram that fills the column keeps its width in the zoom, and its max-width is lifted and then restored", () => {
  withDom("", (window) => {
    const { svg, press } = bind(window, { svg: GANTT });
    press("in");
    assert.match(svg.style.width, /min\(100%, 713px\)/);
    assert.match(svg.style.width, /1\.1/);
    assert.equal(svg.style.maxWidth, "none");
    press("reset");
    assert.equal(svg.style.width, "");
    assert.equal(svg.style.maxWidth, "713px");
  });
});

test("Fit sets what fits the column when the diagram is wider, and 100 % when it fits", () => {
  withDom("", (window) => {
    const wide = bind(window);
    wide.press("fit");
    // 700 px of column for 1200 px.
    assert.equal(wide.store.zoomOf("graph TD\n  A --> B"), 58.33);
    assert.equal(wide.svg.style.width, "699.96px");
    const small = bind(window, {
      svg: `<svg width="400" viewBox="0 0 400 100"></svg>`,
      source: "small",
    });
    small.press("in");
    small.press("fit");
    assert.equal(small.store.zoomOf("small"), 100);
  });
});

test("the zoom belongs to the source: identical sources share it, an edited one starts at the default", () => {
  withDom("", (window) => {
    const store = new ZoomStore();
    const first = bind(window, { store, source: "a" });
    const twin = bind(window, { store, source: "a" });
    const edited = bind(window, { store, source: "a2" });
    first.press("in");
    assert.equal(twin.svg.style.width, "1320px");
    assert.equal(label(twin.block), "110%");
    assert.equal(edited.svg.style.width, "");
  });
});

test("a diagram drawn again (scrolled back, a theme change) comes back at its zoom", () => {
  withDom("", (window) => {
    const store = new ZoomStore();
    const first = bind(window, { store, source: "a" });
    first.press("in");
    first.press("in");
    first.lifetime.abort();
    assert.equal(first.block.querySelector(".mw-zoom"), null);
    const again = bind(window, { store, source: "a" });
    assert.equal(again.svg.style.width, "1500px");
    assert.equal(label(again.block), "125%");
  });
});

test("a diagram whose zoom is not 100 % is drawn without reading the layout", () => {
  withDom("", (window) => {
    const store = new ZoomStore();
    store.set("a", 150);
    const { svg, reads } = bind(window, {
      store,
      source: "a",
    });
    assert.equal(svg.style.width, "1800px");
    assert.equal(reads.count, 0);
  });
});

test("the default setting applies live to diagrams that were not zoomed", () => {
  withDom("", (window) => {
    const store = new ZoomStore();
    const plain = bind(window, { store, source: "plain" });
    const zoomed = bind(window, {
      store,
      source: "zoomed",
    });
    zoomed.press("in");
    store.setDefault(50);
    assert.equal(plain.svg.style.width, "600px");
    assert.equal(label(plain.block), "50%");
    assert.equal(zoomed.svg.style.width, "1320px");
  });
});

test("the diagram starts at the setting's default, and the zoom button goes back to it", () => {
  withDom("", (window) => {
    const store = new ZoomStore(200);
    const { svg, press, block } = bind(window, { store });
    assert.equal(svg.style.width, "2400px");
    assert.equal(label(block), "200%");
    press("in");
    assert.equal(label(block), "250%");
    press("reset");
    assert.equal(svg.style.width, "2400px");
  });
});

test("Ctrl+wheel over the diagram reaches its zoom, and a plain wheel does not", () => {
  withDom("", (window) => {
    const { svg, store, wheel } = bind(window, {
      source: "wheeled",
    });
    // Stopping ends the timer that makes the listener passive again.
    const stop = wheel.listen(window.document.body);
    try {
      const turn = (init: WheelEventInit) =>
        svg.dispatchEvent(
          new window.WheelEvent("wheel", {
            deltaY: -100,
            bubbles: true,
            cancelable: true,
            ...init,
          }),
        );
      turn({});
      assert.equal(store.zoomOf("wheeled"), 100);
      turn({ ctrlKey: true });
      assert.equal(store.zoomOf("wheeled"), 116.18);
    } finally {
      stop();
    }
  });
});

test("the zoom buttons show and hide with Inspect, Copy and Edit, selection included", () => {
  assert.match(css, /\.hybrid-diagram:hover \.mw-zoom\s*\{[^}]*opacity:\s*1/s);
  assert.match(css, /\.hybrid-diagram \.mw-zoom:has\(:focus-visible\)/);
  assert.match(
    css,
    /\.hybrid-diagram\.md-diagram-selected \.mw-zoom[^{]*\{[^}]*opacity:\s*1/s,
  );
  const hide = css.match(
    /\.cm-editor\.mw-external-text-selection \.hybrid-diagram \.inspect-diagram[^{]*\{[^}]*\}/s,
  )?.[0];
  assert.ok(hide);
  assert.match(hide, /\.mw-zoom/);
  assert.match(hide, /pointer-events:\s*none/);
});
