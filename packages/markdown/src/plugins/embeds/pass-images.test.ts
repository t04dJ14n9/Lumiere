import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { withDom } from "../../../test/support/jsdom-globals";
import type { RenderPass, RenderService } from "../render/api";
import { enhanceEmbeds } from "./post-process";
import { EmbedPasses } from "./pass-images";
import type { Resources } from "../resources/api";

test("the first load is measured once, and only the image interacted with acquires controls", (t) => {
  withDom(
    '<main class="cm-content"><section class="hybrid-block"><span data-resource="data:image/png;base64,AAAA"></span><span data-resource="data:image/png;base64,AAAA"></span></section></main>',
    () => {
      const root = document.querySelector("main")!;
      const container = root.querySelector("section")!;
      const passes = new EmbedPasses();
      const measure = t.mock.fn();
      const cleanups = new Set<() => void>();
      t.mock.method(EditorView, "findFromDOM", () => ({
        contentDOM: root,
        state: EditorState.create({ doc: "![[a]] ![[a]]" }),
        posAtDOM: () => 0,
      }));
      const embeds = enhanceEmbeds({
        pass: { ancestry: [], container, measure } as unknown as RenderPass,
        resources: {} as Resources,
        render: {} as RenderService,
        passes,
        open() {},
      });
      passes.set(container, embeds);
      const hosts = container.querySelectorAll<HTMLElement>(".image-embed");
      assert.equal(hosts.length, 2);
      measure.mock.resetCalls();
      hosts[0]!.querySelector("img")!.dispatchEvent(new window.Event("load"));
      assert.equal(measure.mock.callCount(), 1);
      assert.equal(container.querySelector(".mw-zoom"), null);
      assert.equal(passes.zooms, undefined);
      passes.prepare(hosts[1]!, root, cleanups);
      passes.prepare(hosts[1]!, root, cleanups);
      assert.equal(hosts[0]!.querySelector(".mw-zoom"), null);
      assert.equal(hosts[1]!.querySelectorAll(".mw-zoom button").length, 4);
      assert.equal(cleanups.size, 1, "one wheel listener for the session");
      measure.mock.resetCalls();
      hosts[1]!.querySelector("img")!.dispatchEvent(new window.Event("load"));
      assert.equal(
        measure.mock.callCount(),
        1,
        "hover alone needs no extra image-load measure",
      );
      embeds.dispose();
      for (const stop of cleanups) {
        stop();
      }
    },
  );
});

const LINK = "data:image/png;base64,AAAA";

/** A Live Preview block of images whose embeds the plugin enhanced. */
function block(t: TestContext, passes: EmbedPasses, attach: Element | null) {
  const container = document.createElement("section");
  container.className = "hybrid-block";
  container.innerHTML = `<span data-resource="${LINK}"></span><span data-resource="${LINK}"></span>`;
  attach?.append(container);
  const embeds = enhanceEmbeds({
    pass: {
      ancestry: [],
      container,
      measure: t.mock.fn(),
    } as unknown as RenderPass,
    resources: {} as Resources,
    render: {} as RenderService,
    passes,
    open() {},
  });
  passes.set(container, embeds);
  return {
    embeds,
    hosts: [...container.querySelectorAll<HTMLElement>(".image-embed")],
  };
}

const zoomLabel = (host: Element) =>
  host.querySelector<HTMLElement>("[data-zoom=reset]")?.dataset.zoomLabel;

test("two images with the same link show one zoom, whichever is zoomed", (t) => {
  withDom('<main class="cm-content"></main>', () => {
    const root = document.querySelector("main")!;
    const passes = new EmbedPasses();
    const cleanups = new Set<() => void>();
    const { embeds, hosts } = block(t, passes, root);
    // Only the second is hovered; the first follows its zoom all the same.
    passes.prepare(hosts[1]!, root, cleanups);
    assert.equal(hosts[0]!.querySelector(".mw-zoom"), null, "nothing at 100 %");
    hosts[1]!
      .querySelector<HTMLElement>("[data-zoom=in]")!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    assert.equal(zoomLabel(hosts[0]!), "110%");
    assert.equal(zoomLabel(hosts[1]!), "110%");
    // Back to 100 % from the first: the second follows.
    hosts[0]!
      .querySelector<HTMLElement>("[data-zoom=reset]")!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    assert.equal(zoomLabel(hosts[1]!), "100%");
    embeds.dispose();
    for (const stop of cleanups) {
      stop();
    }
  });
});

test("an image drawn again off screen (its file reloaded) keeps its link's zoom and buttons", (t) => {
  withDom('<main class="cm-content"></main>', () => {
    const root = document.querySelector("main")!;
    const passes = new EmbedPasses();
    const cleanups = new Set<() => void>();
    const first = block(t, passes, root);
    passes.prepare(first.hosts[0]!, root, cleanups);
    first.hosts[0]!.querySelector<HTMLElement>("[data-zoom=in]")!.dispatchEvent(
      new window.MouseEvent("click", { bubbles: true }),
    );
    // Drawn again while its widget is out of the document.
    const again = block(t, passes, null);
    assert.equal(zoomLabel(again.hosts[0]!), "110%");
    first.embeds.dispose();
    again.embeds.dispose();
    for (const stop of cleanups) {
      stop();
    }
  });
});

test("an image drawn from a vault file carries the file its link resolved to", (t) => {
  withDom('<main class="cm-content"></main>', () => {
    const root = document.querySelector("main")!;
    const container = document.createElement("section");
    container.className = "hybrid-block";
    container.innerHTML = `<span data-resource="plot.png"></span>`;
    root.append(container);
    // Resolved already (a peek), so the image is drawn synchronously.
    const resources = {
      peek: () => ({
        kind: "image",
        source: "file:///vault/A/plot.png",
        url: "https://webview.test/A/plot.png",
      }),
    } as unknown as Resources;
    const embeds = enhanceEmbeds({
      pass: {
        ancestry: [],
        container,
        measure: t.mock.fn(),
        documentUri: "file:///vault/A/note.md",
      } as unknown as RenderPass,
      resources,
      render: {} as RenderService,
      passes: new EmbedPasses(),
      open() {},
    });
    assert.equal(
      container.querySelector("img")?.dataset.file,
      "file:///vault/A/plot.png",
    );
    embeds.dispose();
  });
});

test("the other drawings are looked for when the zoom leaves 100 %, not on every step", (t) => {
  withDom('<main class="cm-content"></main>', () => {
    const root = document.querySelector("main")!;
    const passes = new EmbedPasses();
    const cleanups = new Set<() => void>();
    const { embeds, hosts } = block(t, passes, root);
    passes.prepare(hosts[1]!, root, cleanups);
    const container = [...passes.keys()][0]!;
    const original = container.querySelectorAll.bind(container);
    let scans = 0;
    container.querySelectorAll = ((selector: string) => {
      scans += selector === ".image-embed > img" ? 1 : 0;
      return original(selector);
    }) as typeof container.querySelectorAll;
    const press = (zoom: string) =>
      hosts[1]!
        .querySelector<HTMLElement>(`[data-zoom=${zoom}]`)!
        .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    press("in");
    press("in");
    press("in");
    assert.equal(scans, 1);
    press("reset");
    press("in");
    assert.equal(scans, 2);
    embeds.dispose();
    for (const cleanup of cleanups) {
      cleanup();
    }
  });
});
