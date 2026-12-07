import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { JSDOM } from "jsdom";
import type { Fence, RenderPass } from "../render/api";

// The SVG cache is shared by renderers and keyed by source: one source per test.
const math = (name: string) => `flowchart LR\n  A["$$x^2$$"] --> B["${name}"]`;
const noMath = (name: string) => `flowchart LR\n  A["x^2"] --> B["${name}"]`;

/** Mounts one diagram in a note, with Mermaid stubbed to draw an empty SVG. */
async function withDiagram(
  options: { trusted: boolean; failing?: boolean; canAllow?: boolean },
  run: (page: {
    host: Element;
    drawn: string[];
    trusts: () => boolean;
    mount: (source: string, element?: HTMLElement) => Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM("<body></body>");
  const globals = {
    document: dom.window.document,
    window: dom.window,
    // The page's own, which its elements accept as an event listener's signal.
    AbortController: dom.window.AbortController,
  };
  const saved = Object.entries(globals).map(
    ([name]) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const { default: mermaid } = await import("mermaid");
  const { DiagramRenderer } = await import("./renderer");
  const origInit = mermaid.initialize;
  // Register the real diagram detectors before initialize is stubbed.
  origInit({ securityLevel: "strict" });
  const origRender = mermaid.render;
  const drawn: string[] = [];
  mermaid.initialize = (() => {}) as typeof mermaid.initialize;
  mermaid.render = (async (id: string, source: string) => {
    drawn.push(source);
    if (options.failing) {
      throw new Error("Parse error");
    }
    return { svg: `<svg id="${id}"></svg>`, bindFunctions: undefined };
  }) as unknown as typeof mermaid.render;
  let trusted = options.trusted;
  const renderer = new DiagramRenderer(
    { debug() {}, warn() {}, error() {} },
    {
      isTrusted: () => trusted,
      canAllow: () => options.canAllow ?? true,
      allow() {
        trusted = true;
      },
    },
    undefined,
    (svg) => svg,
  );
  const host = dom.window.document.createElement("pre");
  dom.window.document.body.append(host);
  const mount = async (source: string, element = host as HTMLElement) => {
    const disposers: Array<() => void> = [];
    let measure = () => {};
    const measured = new Promise<void>((resolve) => {
      measure = resolve;
    });
    const pass = {
      measure,
      onDispose: (dispose: () => void) => disposers.push(dispose),
    } as unknown as RenderPass;
    renderer.render({ language: "mermaid", source, element } as Fence, pass);
    await measured;
  };
  try {
    await run({ host, drawn, trusts: () => trusted, mount });
  } finally {
    mermaid.initialize = origInit;
    mermaid.render = origRender;
    renderer.dispose();
    // Let what the queue still has in flight finish before the page goes.
    await setImmediate();
    for (const [name, descriptor] of saved) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  }
}

/** The queue may paint on any later frame. Wait for the trusted SVG in the DOM. */
async function trustedPaint(host: Element): Promise<void> {
  if (host.querySelector("svg") && !host.querySelector(".mermaid-math-note")) {
    return;
  }
  await new Promise<void>((resolve) => {
    const observer = new host.ownerDocument.defaultView!.MutationObserver(
      () => {
        if (
          host.querySelector("svg") &&
          !host.querySelector(".mermaid-math-note")
        ) {
          observer.disconnect();
          resolve();
        }
      },
    );
    observer.observe(host, { childList: true });
  });
}

test("a diagram with math, in a vault not allowed, is drawn and offers Allow", async () => {
  await withDiagram({ trusted: false }, async ({ host, mount }) => {
    await mount(math("offers"));
    assert.equal(host.querySelectorAll("svg").length, 1);
    const note = host.querySelector(".mermaid-math-note");
    assert.ok(note);
    assert.equal(host.lastElementChild, note);
    assert.equal(
      note.querySelector(".mermaid-guard-description")?.textContent,
      "Math needs HTML labels. Allow them for this vault to draw it.",
    );
    assert.equal(note.querySelectorAll("button").length, 1);
  });
});

test("Allow on the math note trusts the vault and draws the diagram again", async () => {
  await withDiagram(
    { trusted: false },
    async ({ host, drawn, trusts, mount }) => {
      await mount(math("allow"));
      assert.equal(drawn.length, 1);
      host.querySelector<HTMLElement>(".mermaid-math-note button")!.click();
      assert.equal(trusts(), true);
      await trustedPaint(host);
      assert.equal(drawn.length, 2);
      // Drawn again, with the note gone and no second one in its place.
      assert.equal(host.querySelectorAll("svg").length, 1);
      assert.equal(host.querySelector(".mermaid-math-note"), null);
    },
  );
});

test("a diagram without math looks as before: no note", async () => {
  await withDiagram({ trusted: false }, async ({ host, mount }) => {
    await mount(noMath("nomath"));
    assert.equal(host.querySelectorAll("svg").length, 1);
    assert.equal(host.querySelector(".mermaid-math-note"), null);
    assert.deepEqual(
      [...host.children].map((child) => child.localName),
      ["svg", "button"],
    );
  });
});

test("a diagram with math, in a vault that is allowed, has no note", async () => {
  await withDiagram({ trusted: true }, async ({ host, mount }) => {
    await mount(math("trusted"));
    assert.equal(host.querySelectorAll("svg").length, 1);
    assert.equal(host.querySelector(".mermaid-math-note"), null);
    assert.deepEqual(
      [...host.children].map((child) => child.localName),
      ["svg", "button"],
    );
  });
});

test("a diagram with math that fails to draw shows the error guard, with one Allow", async () => {
  await withDiagram(
    { trusted: false, failing: true },
    async ({ host, mount }) => {
      await mount(math("fails"));
      assert.ok(host.querySelector(".mermaid-wrapper.is-guarded"));
      assert.equal(host.querySelector(".mermaid-math-note"), null);
      assert.equal(host.querySelectorAll("button").length, 1);
    },
  );
});

test("Allow redraws other mounted math diagrams in the same editor", async () => {
  await withDiagram({ trusted: false }, async ({ host, mount, drawn }) => {
    const second = host.ownerDocument.createElement("pre");
    host.after(second);
    await mount(math("first mounted"));
    await mount(math("second mounted"), second);
    host.querySelector<HTMLElement>(".mermaid-math-note button")!.click();
    await Promise.all([trustedPaint(host), trustedPaint(second)]);
    assert.equal(drawn.length, 4);
    assert.equal(second.querySelector(".mermaid-math-note"), null);
  });
});

test("in an untrusted workspace a diagram with math says to trust the workspace and offers no Allow", async () => {
  await withDiagram(
    { trusted: false, canAllow: false },
    async ({ host, mount }) => {
      await mount(math("untrusted workspace"));
      assert.equal(host.querySelectorAll("svg").length, 1);
      const note = host.querySelector(".mermaid-math-note");
      assert.ok(note);
      assert.equal(
        note.querySelector(".mermaid-guard-description")?.textContent,
        "Math needs HTML labels. Trust this workspace to allow them.",
      );
      assert.equal(note.querySelectorAll("button").length, 0);
    },
  );
});

test("in an untrusted workspace the error guard offers no Allow", async () => {
  await withDiagram(
    { trusted: false, failing: true, canAllow: false },
    async ({ host, mount }) => {
      await mount(math("fails untrusted workspace"));
      assert.ok(host.querySelector(".mermaid-wrapper.is-guarded"));
      assert.equal(host.querySelectorAll("button").length, 0);
    },
  );
});
