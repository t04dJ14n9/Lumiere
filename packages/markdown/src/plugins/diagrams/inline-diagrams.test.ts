import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { withDom } from "../../../test/support/jsdom-globals";
import type { RenderPass } from "../render/api";
import { InlineDiagrams } from "./inline-diagrams";
import { MermaidQueue } from "./mount-queue";
import { ZoomWheel } from "../../webview/ui/zoom-wheel";

function diagrams(t: TestContext) {
  const renderer = new InlineDiagrams({ debug() {}, warn() {}, error() {} });
  t.mock.method(
    MermaidQueue.prototype,
    "schedule",
    (
      _host: HTMLElement,
      _source: string,
      handlers: { onSvg(svg: string): void },
    ) => {
      handlers.onSvg('<svg width="200" viewBox="0 0 200 200"></svg>');
      return () => {};
    },
  );
  const draw = (source: string, shell = document.createElement("section")) => {
    if (!shell.className) {
      shell.className = "hybrid-block hybrid-diagram";
    }
    document.body.append(shell);
    const host = document.createElement("pre");
    host.dataset.fence = "mermaid";
    shell.append(host);
    const measure = t.mock.fn();
    renderer.render({ source, language: "mermaid", element: host }, {
      container: shell,
      measure,
      onDispose() {},
    } as unknown as RenderPass);
    return { shell, host, measure, svg: host.querySelector("svg")! };
  };
  return { renderer, draw };
}

test("drawing leaves actions and wheel dormant; the first Ctrl+wheel reaches the diagram and updates its untouched twin", (t) => {
  withDom("", (window) => {
    const listen = t.mock.method(ZoomWheel.prototype, "listen");
    const { renderer, draw } = diagrams(t);
    const one = draw("shared");
    const twin = draw("shared");
    assert.equal(document.querySelector(".mw-zoom"), null);
    assert.equal(listen.mock.callCount(), 0);
    assert.equal(
      one.measure.mock.callCount(),
      1,
      "the ordinary SVG measurement only",
    );
    document.body.addEventListener(
      "wheel",
      () => renderer.prepare(one.shell, document.body),
      { capture: true, passive: true },
    );
    one.svg.dispatchEvent(
      new window.WheelEvent("wheel", {
        bubbles: true,
        ctrlKey: true,
        deltaY: -100,
      }),
    );
    assert.equal(listen.mock.callCount(), 1);
    assert.ok(one.svg.style.width);
    assert.equal(twin.svg.style.width, one.svg.style.width);
    assert.equal(twin.shell.querySelector(".mw-zoom"), null);
    renderer.dispose();
  });
});

test("a configured default draws just the SVG, follows live changes, and resets to Mermaid's original width", (t) => {
  withDom("", () => {
    const listen = t.mock.method(ZoomWheel.prototype, "listen");
    const { renderer, draw } = diagrams(t);
    renderer.setDefault(150);
    const one = draw("configured");
    assert.equal(one.svg.style.width, "300px");
    assert.equal(one.measure.mock.callCount(), 1);
    renderer.setDefault(100);
    assert.equal(one.svg.style.width, "");
    assert.equal(document.querySelector(".mw-zoom"), null);
    assert.equal(listen.mock.callCount(), 0);
    renderer.dispose();
  });
});

for (const kind of ["hybrid-callout", "hybrid-embed"]) {
  test(`fences in a ${kind} get the live default and their own Inspect/zoom controls`, (t) => {
    withDom("", () => {
      const { renderer, draw } = diagrams(t);
      renderer.setDefault(150);
      const shell = document.createElement("section");
      shell.className = `hybrid-block ${kind}`;
      const first = draw("one", shell);
      const second = draw("two", shell);
      assert.equal(first.svg.style.width, "300px");
      assert.equal(second.svg.style.width, "300px");
      assert.equal(shell.querySelector(".mw-zoom"), null);
      const inspect = second.host.previousElementSibling as HTMLElement;
      assert.ok(inspect.matches("button.inspect-diagram"));
      renderer.prepare(inspect, document.body);
      const controls = inspect.previousElementSibling!;
      controls.querySelector<HTMLButtonElement>('[data-zoom="in"]')!.click();
      assert.equal(second.svg.style.width, "350px");
      renderer.setDefault(50);
      assert.equal(first.svg.style.width, "100px");
      assert.equal(second.svg.style.width, "350px");
      assert.equal(shell.querySelectorAll(".mw-zoom").length, 1);
      renderer.dispose();
      assert.equal(shell.querySelector(".mw-zoom, .inspect-diagram"), null);
    });
  });
}
