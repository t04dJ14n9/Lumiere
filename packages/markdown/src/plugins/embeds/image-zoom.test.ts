import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { withDom, type DomWindow } from "../../../test/support/jsdom-globals";
import { ZoomStore } from "../../shared/zoom-store";
import { ZoomWheel } from "../../webview/ui/zoom-wheel";
import { bindImageZoom, type ImageZooms } from "./image-zoom";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "embeds.css"),
  "utf8",
);

const IMAGE = `<span class="md-inline-render"><span class="image-embed"><img src="a.png"><div class="embed-actions"><button class="inspect-image">⤢</button></div></span></span>`;

interface Shown {
  naturalWidth?: number;
  authorWidth?: number;
  isComplete?: boolean;
  key?: string;
  zooms?: ImageZooms;
}

/** The render pass the image is drawn in: a Live Preview block. */
function passIn(window: DomWindow, host: HTMLElement, measured: string[]) {
  const container = window.document.createElement("div");
  container.className = "hybrid-block";
  host.parentElement?.append(container);
  container.append(host);
  return { container, measure: () => measured.push("measure") };
}

/** The embed's placeholder, which carries a width written in the source. */
function nodeWritten(window: DomWindow, width: number | undefined) {
  const node = window.document.createElement("span");
  if (width !== undefined) {
    node.dataset.width = String(width);
  }
  return node;
}

/** Bind an image's zoom the way the embeds plugin does. */
function bind(window: DomWindow, shown: Shown = {}) {
  const zooms = shown.zooms ?? {
    store: new ZoomStore(),
    wheel: new ZoomWheel(),
  };
  const wrap = window.document.createElement("div");
  wrap.innerHTML = IMAGE;
  window.document.body.append(wrap);
  const host = wrap.querySelector(".image-embed") as HTMLElement;
  const image = host.querySelector("img") as HTMLImageElement;
  const actions = host.querySelector(".embed-actions") as HTMLElement;
  const reads = { natural: 0, layout: 0 };
  Object.defineProperty(image, "naturalWidth", {
    get: () => {
      reads.natural++;
      return shown.naturalWidth ?? 1200;
    },
  });
  Object.defineProperty(image, "complete", {
    get: () => shown.isComplete ?? true,
  });
  image.getBoundingClientRect = () => {
    reads.layout++;
    return { left: 0, width: 0 } as DOMRect;
  };
  const lifetime = new AbortController();
  const measured: string[] = [];
  bindImageZoom({
    zooms,
    pass: passIn(window, host, measured),
    node: nodeWritten(window, shown.authorWidth),
    host,
    image,
    actions,
    key: shown.key ?? "file:///vault/a.png",
    signal: lifetime.signal,
  });
  const press = (action: string) =>
    actions
      .querySelector<HTMLElement>(`[data-zoom="${action}"]`)!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  return { zooms, host, image, actions, reads, lifetime, measured, press };
}

/** The widths a zoom draws, as jsdom writes them back (it puts the factor first). */
const drawn = (base: number, factor: number) => ({
  host: `calc(${factor} * min(${base}px, 100%))`,
  image: `max(100%, ${factor} * min(${base}px, 100%))`,
});

const label = (actions: Element) =>
  actions.querySelector("[data-zoom=reset]")?.textContent;

test("at 100 % the image and its host are not touched, and nothing is read", () => {
  withDom("", (window) => {
    const { host, image, reads } = bind(window);
    assert.equal(host.getAttribute("style"), null);
    assert.equal(image.getAttribute("style"), null);
    assert.deepEqual(reads, { natural: 0, layout: 0 });
  });
});

test("the buttons join the Inspect button in the image's bar, before it", () => {
  withDom("", (window) => {
    const { actions } = bind(window);
    const kids = [...actions.children].map((child) => child.className);
    assert.deepEqual(kids, ["mw-zoom", "inspect-image"]);
    assert.equal(label(actions), "100%");
  });
});

test("a zoom is the image's own width times the zoom, with the cap lifted for the image only", () => {
  withDom("", (window) => {
    const { host, image, press, actions, measured } = bind(window);
    press("in");
    assert.equal(host.style.width, drawn(1200, 1.1).host);
    assert.equal(image.style.width, drawn(1200, 1.1).image);
    assert.equal(image.style.maxWidth, "none");
    assert.equal(image.style.height, "auto");
    assert.equal(image.style.transform, "");
    assert.equal(label(actions), "110%");
    assert.deepEqual(measured, ["measure"]);
  });
});

test("an image with a written size zooms from that size", () => {
  withDom("", (window) => {
    const { host, image, press } = bind(window, {
      authorWidth: 300,
      naturalWidth: 1200,
    });
    press("in");
    press("in");
    assert.equal(host.style.width, drawn(300, 1.25).host);
    assert.equal(image.style.width, drawn(300, 1.25).image);
  });
});

test("going back to 100 % leaves the image and its host as they were", () => {
  withDom("", (window) => {
    const { host, image, press } = bind(window);
    press("in");
    press("out");
    assert.equal(host.getAttribute("style"), "");
    assert.equal(image.getAttribute("style"), "");
    assert.equal(image.style.maxWidth, "");
  });
});

test("an image whose width is not known yet is zoomed when it loads", () => {
  withDom("", (window) => {
    const zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
    zooms.store.set("file:///vault/a.png", 200);
    let natural = 0;
    const wrap = window.document.createElement("div");
    wrap.innerHTML = IMAGE;
    const host = wrap.querySelector(".image-embed") as HTMLElement;
    const image = host.querySelector("img") as HTMLImageElement;
    Object.defineProperty(image, "naturalWidth", { get: () => natural });
    Object.defineProperty(image, "complete", { get: () => natural > 0 });
    const measured: string[] = [];
    bindImageZoom({
      zooms,
      pass: passIn(window, host, measured),
      node: nodeWritten(window, undefined),
      host,
      image,
      actions: host.querySelector(".embed-actions") as HTMLElement,
      key: "file:///vault/a.png",
      signal: new AbortController().signal,
    });
    assert.equal(image.style.width, "");
    natural = 800;
    image.dispatchEvent(new window.Event("load"));
    assert.equal(host.style.width, drawn(800, 2).host);
    assert.equal(image.style.width, drawn(800, 2).image);
    assert.deepEqual(measured, ["measure"]);
  });
});

test("Fit sets 100 %: an image already shrinks to the column", () => {
  withDom("", (window) => {
    const { press, zooms, host } = bind(window);
    press("in");
    press("in");
    press("fit");
    assert.equal(zooms.store.zoomOf("file:///vault/a.png"), 100);
    assert.equal(host.getAttribute("style"), "");
  });
});

test("the same image drawn twice shares a zoom; another file does not", () => {
  withDom("", (window) => {
    const zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
    const first = bind(window, { zooms });
    const twin = bind(window, { zooms });
    const other = bind(window, { zooms, key: "b.png" });
    first.press("in");
    assert.equal(twin.image.style.width, drawn(1200, 1.1).image);
    assert.equal(label(twin.actions), "110%");
    assert.equal(other.image.style.width, "");
  });
});

test("an image drawn again (scrolled back) comes back at its zoom", () => {
  withDom("", (window) => {
    const zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
    const first = bind(window, { zooms });
    first.press("in");
    first.lifetime.abort();
    const again = bind(window, { zooms });
    assert.equal(again.image.style.width, drawn(1200, 1.1).image);
    assert.equal(label(again.actions), "110%");
  });
});

test("when its lifetime ends the host, which an embed shown again keeps, is left as drawn", () => {
  withDom("", (window) => {
    const { host, press, lifetime } = bind(window);
    press("in");
    lifetime.abort();
    assert.equal(host.style.width, "");
  });
});

test("Ctrl+wheel over the image zooms it, and the size keys' source is not involved", () => {
  withDom("", (window) => {
    const { host, image, zooms } = bind(window);
    const stop = zooms.wheel.listen(window.document.body);
    try {
      image.dispatchEvent(
        new window.WheelEvent("wheel", {
          ctrlKey: true,
          deltaY: 100,
          bubbles: true,
          cancelable: true,
        }),
      );
      assert.equal(zooms.store.zoomOf("file:///vault/a.png"), 86.07);
      assert.equal(host.style.width, drawn(1200, 0.8607).host);
    } finally {
      stop();
    }
  });
});

test("the zoom buttons show with the bar, also for the keyboard, and a small image keeps Inspect alone", () => {
  assert.match(
    css,
    /\.image-embed\.image-embed-compact \.mw-zoom\s*\{[^}]*display:\s*none/s,
  );
  assert.match(css, /\.image-embed \.embed-actions \.mw-zoom/);
  // A zoom button reached by Tab shows the bar, as the Inspect button does.
  assert.match(
    css,
    /\.image-embed \.embed-actions:has\(:focus-visible\)[^{]*\{[^}]*opacity:\s*1/s,
  );
});

test("an image in a hover preview, outside the note's blocks and lines, gets no zoom", () => {
  withDom("", (window) => {
    const wrap = window.document.createElement("div");
    wrap.innerHTML = IMAGE;
    const host = wrap.querySelector(".image-embed") as HTMLElement;
    const actions = host.querySelector(".embed-actions") as HTMLElement;
    bindImageZoom({
      zooms: { store: new ZoomStore(), wheel: new ZoomWheel() },
      pass: { container: wrap, measure: () => {} },
      node: nodeWritten(window, undefined),
      host,
      image: host.querySelector("img") as HTMLImageElement,
      actions,
      key: "a.png",
      signal: new AbortController().signal,
    });
    assert.equal(actions.querySelector(".mw-zoom"), null);
  });
});
