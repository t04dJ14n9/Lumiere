import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import type { Context } from "@workshop/core";
import type { RenderPass, RenderService } from "./api";
import { renderWebview } from "./webview";

/**
 * The render plugin with the parts of its context `into` reads. `serial`
 * stands in for the pre- and post-processors: it registers a disposer on the
 * pass, as a real processor does, then does what `behaviour` says.
 */
function renderWith(behaviour: {
  pre?: "reject" | "throw";
  post?: "reject";
  /** A disposer that fails to undo what the processor did. */
  failingDisposer?: true;
}): {
  service: RenderService;
  released: string[];
  warnings: string[];
  stop(): Promise<void>;
} {
  const released: string[] = [];
  const warnings: string[] = [];
  const effects: (() => unknown)[] = [];
  let service: RenderService | undefined;
  const ctx = {
    effect: (run: () => unknown) => effects.push(run),
    provide: (_name: string, value: RenderService) => {
      service = value;
    },
    logger: { warn: (message: string) => warnings.push(message) },
    editor: { settings: { strictLineBreaks: false } },
    markdown: {
      renderer: {
        ready: () => Promise.resolve(),
        renderMarkdown: () => "<p>rendered</p>",
      },
    },
    bail: () => undefined,
    serial: (event: string, pass: RenderPass) => {
      pass.onDispose(() => {
        released.push(event);
      });
      if (behaviour.failingDisposer) {
        pass.onDispose(() => {
          throw new Error("cannot undo");
        });
      }
      const failure = event === "render/preProcess" ? "pre" : "post";
      if (failure === "pre" && behaviour.pre === "throw") {
        throw new Error("pre threw");
      }
      if (failure === "pre" && behaviour.pre === "reject") {
        return Promise.reject(new Error("pre rejected"));
      }
      if (failure === "post" && behaviour.post === "reject") {
        return Promise.reject(new Error("post rejected"));
      }
      return Promise.resolve();
    },
  } as unknown as Context;
  (renderWebview.apply as (ctx: Context, config: { trusted: boolean }) => void)(
    ctx,
    { trusted: true },
  );
  return {
    service: service!,
    released,
    warnings,
    stop: async () => {
      for (const run of effects) {
        const cleanup = run();
        if (typeof cleanup === "function") {
          await cleanup();
        }
      }
    },
  };
}

const names = ["window", "document"] as const;
const previous = new Map<string, PropertyDescriptor | undefined>();
let dom: JSDOM | undefined;

// DOMPurify loads in the background when the service starts and needs a
// window, so the globals stay for the whole file rather than one test.
before(() => {
  dom = new JSDOM("");
  const values = { window: dom.window, document: dom.window.document };
  for (const name of names) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: values[name],
    });
  }
});

after(() => {
  dom?.window.close();
  for (const [name, descriptor] of previous) {
    if (descriptor) {
      Object.defineProperty(globalThis, name, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }
});

const newContainer = () => dom!.window.document.createElement("div");

for (const [name, behaviour, message, released] of [
  ["rejects", { pre: "reject" }, /pre rejected/, ["render/preProcess"]],
  ["throws", { pre: "throw" }, /pre threw/, ["render/preProcess"]],
  [
    "post-processing rejects",
    { post: "reject" },
    /post rejected/,
    ["render/preProcess", "render/postProcess"],
  ],
] as const) {
  test(`a pass whose processing ${name} is disposed before the failure reaches the caller`, async () => {
    const { service, released: seen } = renderWith(behaviour);
    await assert.rejects(service.into(newContainer(), "text"), message);
    assert.deepEqual(seen, [...released].reverse());
  });
}

test("a failed pass's own cleanup error is logged, and the failure still reaches the caller", async () => {
  const { service, released, warnings } = renderWith({
    pre: "reject",
    failingDisposer: true,
  });
  await assert.rejects(service.into(newContainer(), "text"), /pre rejected/);
  // The disposer after the failing one still ran.
  assert.deepEqual(released, ["render/preProcess"]);
  assert.deepEqual(warnings, ["Render pass cleanup failed"]);
});

test("HTML handed over as such is sanitized, and no Markdown in it is read", async () => {
  const { service } = renderWith({});
  const container = newContainer();
  await service.into(
    container,
    '<abbr title="t" onclick="x()">**a**</abbr><script>x()</script>',
    { html: true },
  );
  assert.equal(container.innerHTML, '<abbr title="t">**a**</abbr>');
});
