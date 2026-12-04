import test from "node:test";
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
        pass: { container, measure } as unknown as RenderPass,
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
