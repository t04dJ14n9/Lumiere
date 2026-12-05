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
  /** The width attribute the source wrote: `|300` or `![alt|300](a.png)`. */
  authorWidth?: number;
  authorHeight?: number;
  /** What the image is drawn at now: the layout's answer. 0: not laid out. */
  renderedWidth?: number;
  naturalHeight?: number;
  isComplete?: boolean;
  inlineReserve?: number;
  /** The note's font size where the image is drawn, in px. */
  fontSize?: number;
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
  if (shown.fontSize !== undefined) {
    host.style.fontSize = `${shown.fontSize}px`;
  }
  const image = host.querySelector("img") as HTMLImageElement;
  const actions = host.querySelector(".embed-actions") as HTMLElement;
  const reads = { natural: 0, layout: 0 };
  if (shown.authorWidth !== undefined) {
    image.setAttribute("width", String(shown.authorWidth));
  }
  if (shown.authorHeight !== undefined) {
    image.setAttribute("height", String(shown.authorHeight));
  }
  Object.defineProperty(image, "naturalWidth", {
    get: () => {
      reads.natural++;
      return shown.naturalWidth ?? 1200;
    },
  });
  Object.defineProperty(image, "naturalHeight", {
    get: () => shown.naturalHeight ?? shown.naturalWidth ?? 1200,
  });
  Object.defineProperty(image, "complete", {
    get: () => shown.isComplete ?? true,
  });
  image.getBoundingClientRect = () => {
    reads.layout++;
    return { left: 0, width: shown.renderedWidth ?? 0 } as DOMRect;
  };
  const lifetime = new AbortController();
  const measured: string[] = [];
  const pass = passIn(window, host, measured);
  if (shown.inlineReserve !== undefined) {
    pass.container.className = "md-inline-render";
    pass.container.style.minHeight = `${shown.inlineReserve}px`;
  }
  bindImageZoom({
    zooms,
    pass,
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
  image: `min(${Number((base * factor).toFixed(2))}px, ${Math.max(100, Number((factor * 100).toFixed(2)))}%)`,
});

const label = (actions: Element) =>
  actions.querySelector<HTMLElement>("[data-zoom=reset]")?.dataset.zoomLabel;

test("at 100 % the image and its host are not touched, and the layout is not read", () => {
  withDom("", (window) => {
    const { host, image, reads } = bind(window);
    assert.equal(host.getAttribute("style"), null);
    assert.equal(image.getAttribute("style"), null);
    assert.equal(reads.layout, 0);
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

test("two links (another written size) zoom independently, including a wider remount", () => {
  withDom("", (window) => {
    const zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
    const narrow = { zooms, key: "first", renderedWidth: 120 };
    const wide = { zooms, key: "second", renderedWidth: 400 };
    const first = bind(window, narrow);
    for (let step = 0; step < 3; step++) {
      first.press("in");
    }
    const second = bind(window, wide);
    assert.equal(second.image.style.width, "");
    assert.equal(label(second.actions), "100%");
    for (let step = 0; step < 3; step++) {
      second.press("in");
    }
    assert.equal(first.image.style.width, drawn(120, 1.5).image);
    second.lifetime.abort();
    assert.equal(bind(window, wide).image.style.width, drawn(400, 1.5).image);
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
  assert.doesNotMatch(
    css,
    /\.image-embed\.image-embed-compact \.mw-zoom\s*\{[^}]*display:\s*none/s,
  );
  assert.match(css, /\.image-embed \.embed-actions \.mw-zoom/);
  // Too small for the bar: Inspect alone. Otherwise the bar wraps inside the image.
  assert.match(
    css,
    /\.image-embed\.image-embed-tight \.mw-zoom\s*\{[^}]*display:\s*none/s,
  );
  assert.match(
    css,
    /\.image-embed:not\([^)]*\) \.embed-actions:has\(\.mw-zoom\)\s*\{[^}]*flex-wrap:\s*wrap[^}]*max-width:\s*calc\(100% - 16px\)/s,
  );
  // A zoom button reached by Tab shows the bar, as the Inspect button does.
  assert.match(
    css,
    /\.image-embed \.embed-actions:has\(:focus-visible\)[^{]*\{[^}]*opacity:\s*1/s,
  );
});

test("a zoom multiplies the width the image shows, which no attribute may say", () => {
  withDom("", (window) => {
    // Drawn at 120 px by a path the code does not know: only the layout says so.
    const { host, image, press } = bind(window, {
      naturalWidth: 40,
      renderedWidth: 120,
    });
    press("in");
    assert.equal(host.style.width, drawn(120, 1.1).host);
    assert.equal(image.style.width, drawn(120, 1.1).image);
  });
});

test("a Markdown image with a written size, of a smaller picture, zooms from the size it shows", () => {
  withDom("", (window) => {
    // `![Pic|120](a.png)` of a 40 px picture: the width attribute is 120.
    const { image, press } = bind(window, {
      authorWidth: 120,
      naturalWidth: 40,
      renderedWidth: 120,
    });
    press("in");
    assert.equal(image.style.width, drawn(120, 1.1).image);
  });
});

test("the shown width is read once, when the reader first zooms, and kept while it stays zoomed", () => {
  withDom("", (window) => {
    const { press, reads, host } = bind(window, { renderedWidth: 120 });
    assert.equal(reads.layout, 0);
    press("in");
    press("in");
    press("out");
    assert.equal(reads.layout, 1);
    assert.equal(host.style.width, drawn(120, 1.1).host);
  });
});

test("back at 100 % the shown width is forgotten, so an edited size is measured again", () => {
  withDom("", (window) => {
    const shown: Shown = { renderedWidth: 120 };
    const { press, reads, image } = bind(window, shown);
    press("in");
    press("reset");
    assert.equal(image.getAttribute("style"), "");
    shown.renderedWidth = 200;
    press("in");
    assert.equal(reads.layout, 2);
    assert.equal(image.style.width, drawn(200, 1.1).image);
  });
});

test("an image drawn with a zoom already set is zoomed without reading the layout", () => {
  withDom("", (window) => {
    const zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
    zooms.store.set("file:///vault/a.png", 150);
    const { image, reads } = bind(window, {
      zooms,
      authorWidth: 120,
      naturalWidth: 40,
      renderedWidth: 120,
    });
    assert.equal(image.style.width, drawn(120, 1.5).image);
    assert.equal(reads.layout, 0);
  });
});

const tight = (host: Element) => host.classList.contains("image-embed-tight");

test("an image with room for the bar has the zoom buttons, and one too small has Inspect alone", () => {
  withDom("", (window) => {
    assert.equal(tight(bind(window, { naturalWidth: 120 }).host), false);
    assert.equal(tight(bind(window, { naturalWidth: 100 }).host), false);
    assert.equal(tight(bind(window, { naturalWidth: 90 }).host), true);
    // A written size is what it shows: `![[a.png|80]]` of a 1200 px picture.
    assert.equal(
      tight(bind(window, { naturalWidth: 1200, authorWidth: 80 }).host),
      true,
    );
  });
});

test("at a large note font, an image too small for the larger bar has Inspect alone", () => {
  withDom("", (window) => {
    const shown = { naturalWidth: 40, authorWidth: 100, fontSize: 40 };
    assert.equal(
      bind(window, shown).host.classList.contains("image-embed-tight"),
      true,
    );
    const wide = { naturalWidth: 400, authorWidth: 300, fontSize: 40 };
    assert.equal(
      bind(window, wide).host.classList.contains("image-embed-tight"),
      false,
    );
  });
});

test("a font changed after the buttons were set up is read again on the next zoom", () => {
  withDom("", (window) => {
    const shown = { naturalWidth: 400, authorWidth: 120, fontSize: 16 };
    const { host, press } = bind(window, shown);
    assert.equal(host.classList.contains("image-embed-tight"), false);
    host.style.fontSize = "40px";
    press("in");
    assert.equal(host.classList.contains("image-embed-tight"), true);
  });
});

test("a short image has Inspect alone too, however wide", () => {
  withDom("", (window) => {
    const { host } = bind(window, { naturalWidth: 300, naturalHeight: 60 });
    assert.equal(tight(host), true);
  });
});

test("a banner written tall keeps Reset and Fit when zoom reveals its natural proportions", () => {
  withDom("", (window) => {
    const { actions, host, press } = bind(window, {
      authorWidth: 200,
      authorHeight: 160,
      naturalWidth: 400,
      naturalHeight: 40,
      renderedWidth: 200,
    });
    const style = window.document.createElement("style");
    style.textContent = css;
    window.document.head.append(style);
    const controls = actions.querySelector<HTMLElement>(".mw-zoom")!;
    assert.notEqual(window.getComputedStyle(controls).display, "none");
    press("in");
    assert.equal(tight(host), false);
    assert.equal(host.style.minHeight, "88px");
    // A late image load updates Inspect's compact styling from the drawn height.
    host.classList.add("image-embed-compact");
    assert.notEqual(window.getComputedStyle(controls).display, "none");
    press("fit");
    assert.equal(label(actions), "100%");
  });
});

test("the bar is decided at 100 %: an image that has the buttons keeps them zoomed out", () => {
  withDom("", (window) => {
    const { host, press } = bind(window, {
      naturalWidth: 300,
      renderedWidth: 300,
    });
    assert.equal(tight(host), false);
    for (const step of [90, 75, 67, 50, 33, 25]) {
      press("out");
      assert.equal(tight(host), false, `${step} %`);
    }
    press("reset");
    assert.equal(tight(host), false);
  });
});

test("a zoomed-out image smaller than the bar keeps the room for it, and gives it back zoomed in", () => {
  withDom("", (window) => {
    const { host, press } = bind(window, {
      naturalWidth: 300,
      renderedWidth: 300,
    });
    for (const step of [90, 75, 67, 50]) {
      press("out");
      // 300 px at 50 % is 150 px: room for the bar.
      assert.equal(host.style.minWidth, "", `${step} %`);
    }
    press("out");
    // 33 %: 99 px, narrower than the bar needs.
    assert.equal(host.style.minWidth, "100px");
    assert.equal(host.style.minHeight, "88px");
    press("in");
    assert.equal(host.style.minWidth, "");
    assert.equal(host.style.minHeight, "");
    press("out");
    press("reset");
    assert.equal(host.getAttribute("style"), "");
  });
});

test("an image too small for the bar at 100 % has Inspect alone at every zoom, with no room kept", () => {
  withDom("", (window) => {
    const { host, zooms } = bind(window, { naturalWidth: 90 });
    assert.equal(tight(host), true);
    for (const percent of [25, 200, 400]) {
      zooms.store.set("file:///vault/a.png", percent);
      assert.equal(tight(host), true, `${percent} %`);
      assert.equal(host.style.minWidth, "");
    }
  });
});

test("a 120 px square at 25% draws at 30 px inside the larger toolbar host", () => {
  withDom("", (window) => {
    const { host, image, zooms } = bind(window, {
      renderedWidth: 120,
      naturalWidth: 120,
    });
    zooms.store.set("file:///vault/a.png", 25);
    assert.equal(host.style.minWidth, "100px");
    assert.equal(image.style.width, "min(30px, 100%)");
    assert.equal(image.style.height, "auto");
  });
});

test("zooming an inline |400x400 releases its 416px height reserve until reset or teardown", () => {
  withDom("", (window) => {
    const { host, image, lifetime, press, zooms } = bind(window, {
      authorWidth: 400,
      authorHeight: 400,
      inlineReserve: 416,
    });
    const widget = host.parentElement!;
    assert.equal(widget.style.minHeight, "416px");
    zooms.store.set("file:///vault/a.png", 50);
    assert.equal(image.style.width, drawn(400, 0.5).image);
    assert.equal(widget.style.minHeight, "");
    press("out");
    press("reset");
    assert.equal(widget.style.minHeight, "416px");
    press("out");
    lifetime.abort();
    assert.equal(widget.style.minHeight, "416px");
  });
});

test("an image rendered by a nested pass never releases an enclosing inline widget's reserve", () => {
  withDom("", (window) => {
    const { host, press } = bind(window);
    const outer = host.closest<HTMLElement>(".md-inline-render")!;
    outer.style.minHeight = "416px";
    press("out");
    assert.equal(outer.style.minHeight, "416px");
  });
});

test("an image drawn again while zoomed is the width it was, not its own width times the zoom", () => {
  withDom("", (window) => {
    // 1200 px natural, shown at the 700 px column: zoomed to 150 %.
    const zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
    const first = bind(window, {
      zooms,
      naturalWidth: 1200,
      renderedWidth: 700,
    });
    for (let step = 0; step < 3; step++) {
      first.press("in");
    }
    assert.equal(zooms.store.zoomOf("file:///vault/a.png"), 150);
    assert.equal(first.image.style.width, drawn(700, 1.5).image);
    // Scrolled far away: the widget is unmounted, and mounted again.
    first.lifetime.abort();
    const again = bind(window, {
      zooms,
      naturalWidth: 1200,
      renderedWidth: 0,
    });
    assert.equal(again.image.style.width, drawn(700, 1.5).image);
    assert.equal(again.host.style.width, drawn(700, 1.5).host);
    assert.equal(again.reads.layout, 0);
  });
});

test("the stored width is forgotten when the link returns to 100 %", () => {
  withDom("", (window) => {
    const zooms = { store: new ZoomStore(), wheel: new ZoomWheel() };
    const shown = { zooms, naturalWidth: 1200, renderedWidth: 700 };
    const first = bind(window, shown);
    first.press("in");
    assert.equal(zooms.store.baseOf("file:///vault/a.png"), 700);
    first.press("reset");
    assert.equal(zooms.store.baseOf("file:///vault/a.png"), undefined);
  });
});

test("an image that has not loaded is not tight until it has a size", () => {
  withDom("", (window) => {
    const wrap = window.document.createElement("div");
    wrap.innerHTML = IMAGE;
    const host = wrap.querySelector(".image-embed") as HTMLElement;
    const image = host.querySelector("img") as HTMLImageElement;
    let natural = 0;
    Object.defineProperty(image, "naturalWidth", { get: () => natural });
    Object.defineProperty(image, "naturalHeight", { get: () => natural });
    Object.defineProperty(image, "complete", { get: () => natural > 0 });
    bindImageZoom({
      zooms: { store: new ZoomStore(), wheel: new ZoomWheel() },
      pass: passIn(window, host, []),
      host,
      image,
      actions: host.querySelector(".embed-actions") as HTMLElement,
      key: "a.png",
      signal: new AbortController().signal,
    });
    assert.equal(tight(host), false);
    natural = 60;
    image.dispatchEvent(new window.Event("load"));
    assert.equal(tight(host), true);
  });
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
      host,
      image: host.querySelector("img") as HTMLImageElement,
      actions,
      key: "a.png",
      signal: new AbortController().signal,
    });
    assert.equal(actions.querySelector(".mw-zoom"), null);
  });
});
