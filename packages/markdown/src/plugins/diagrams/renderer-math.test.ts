import assert from "node:assert/strict";
import test from "node:test";
import type { SanitizeGraphicsOptions } from "../../webview/ui/graphics";

/** One Mermaid render of `source`, with what the sanitizer was asked to keep. */
async function sanitizeRequest(
  trusted: boolean,
  source: string,
): Promise<SanitizeGraphicsOptions | undefined> {
  const { default: mermaid } = await import("mermaid");
  const { DiagramRenderer } = await import("./renderer");
  const origInit = mermaid.initialize;
  // Register the real diagram detectors before initialize is stubbed.
  origInit({ securityLevel: "strict" });
  const origRender = mermaid.render;
  mermaid.initialize = (() => {}) as typeof mermaid.initialize;
  mermaid.render = (async (id: string) => ({
    svg: `<svg id="${id}"></svg>`,
    bindFunctions: undefined,
  })) as unknown as typeof mermaid.render;
  let asked: SanitizeGraphicsOptions | undefined;
  const renderer = new DiagramRenderer(
    { debug() {}, warn() {}, error() {} },
    { isTrusted: () => trusted, allow() {} },
    undefined,
    (svg, options) => {
      asked = options;
      return svg;
    },
  );
  try {
    await (
      renderer as unknown as { renderMermaidSvg(src: string): Promise<string> }
    ).renderMermaidSvg(source);
    return asked;
  } finally {
    mermaid.initialize = origInit;
    mermaid.render = origRender;
    renderer.dispose();
  }
}

test("an allowed vault's diagram is sanitized with MathML kept", async () => {
  const asked = await sanitizeRequest(true, 'flowchart LR\n  A["$$x^2$$"]');
  assert.equal(asked?.allowForeignObject, true);
  assert.equal(asked?.allowMathMl, true);
});

test("a diagram of an allowed vault asks for MathML whatever it holds", async () => {
  const asked = await sanitizeRequest(true, "flowchart LR\n  A --> B");
  assert.equal(asked?.allowMathMl, true);
});

test("a diagram of a vault not allowed is sanitized with no MathML", async () => {
  for (const source of [
    'flowchart LR\n  A["$$x^2$$"]',
    "flowchart LR\n  A --> B",
  ]) {
    const asked = await sanitizeRequest(false, source);
    assert.equal(asked?.allowForeignObject, true);
    assert.notEqual(asked?.allowMathMl, true);
  }
});
