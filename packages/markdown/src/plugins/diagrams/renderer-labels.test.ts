import assert from "node:assert/strict";
import test from "node:test";
import type { DiagramRenderer } from "./renderer";
import { escapeLabelAngles } from "./label-angles";

/** A renderer whose Mermaid only records the sources it is asked to draw. */
async function withRecordingMermaid(
  run: (
    drawn: string[],
    draw: (source: string) => Promise<string>,
    cacheKey: (source: string) => string,
  ) => Promise<void>,
): Promise<void> {
  const { default: mermaid } = await import("mermaid");
  const { DiagramRenderer: Renderer } = await import("./renderer");
  const origInit = mermaid.initialize;
  // Register the real diagram detectors before initialize is stubbed.
  origInit({ securityLevel: "strict" });
  const origRender = mermaid.render;
  const drawn: string[] = [];
  mermaid.initialize = (() => {}) as typeof mermaid.initialize;
  mermaid.render = (async (id: string, source: string) => {
    drawn.push(source);
    return { svg: `<svg id="${id}"></svg>`, bindFunctions: undefined };
  }) as unknown as typeof mermaid.render;
  const renderer: DiagramRenderer = new Renderer(
    { debug() {}, warn() {}, error() {} },
    { isTrusted: () => false, allow() {} },
    undefined,
    (svg) => svg,
  );
  const hidden = renderer as unknown as {
    renderMermaidSvg(source: string): Promise<string>;
    cacheKeyFor(source: string): string;
  };
  try {
    await run(
      drawn,
      (source) => hidden.renderMermaidSvg(source),
      (source) => hidden.cacheKeyFor(source),
    );
  } finally {
    mermaid.initialize = origInit;
    mermaid.render = origRender;
    renderer.dispose();
  }
}

test("Mermaid is handed labels whose < and > are entities", async () => {
  await withRecordingMermaid(async (drawn, draw) => {
    await draw(
      'flowchart LR\n  A["sigma(<h_t, k_t>/sqrt(d))"] --> B["k >= 1"]',
    );
    assert.deepEqual(drawn, [
      'flowchart LR\n  A["sigma(#lt;h_t, k_t#gt;/sqrt(d))"] --> B["k #gt;= 1"]',
    ]);
  });
});

test("a source without brackets in labels reaches Mermaid as written", async () => {
  await withRecordingMermaid(async (drawn, draw) => {
    const source = 'sequenceDiagram\n  A->>B: "hi"\n  B-->>A: ok';
    await draw(source);
    assert.deepEqual(drawn, [source]);
  });
});

test("the cache key still holds the note's own source", async () => {
  await withRecordingMermaid(async (_drawn, _draw, cacheKey) => {
    const source = 'flowchart LR\n  A["a<b"]';
    assert.ok(cacheKey(source).endsWith(`|${source}`));
  });
});

test("a sequence diagram's syntax reaches Mermaid as written, its quoted brackets as codes", async () => {
  await withRecordingMermaid(async (drawn, draw) => {
    await draw('sequenceDiagram\n  A->>B: "x < y"\n  B-->>A: "k >= 1"');
    assert.deepEqual(drawn, [
      'sequenceDiagram\n  A->>B: "x #lt; y"\n  B-->>A: "k #gt;= 1"',
    ]);
  });
});

test("a diagram type not measured reaches Mermaid as written", async () => {
  await withRecordingMermaid(async (drawn, draw) => {
    const source = 'radar-beta\n  axis a["x<y"]';
    await draw(source);
    assert.deepEqual(drawn, [source]);
  });
});

test("the types the escape covers are the ids Mermaid gives their keywords", async () => {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({ securityLevel: "strict" });
  for (const source of [
    'flowchart LR\n  A["a<b"]',
    'graph TD\n  A["a<b"]',
    'flowchart-elk LR\n  A["a<b"]',
    'sequenceDiagram\n  A->>B: "a<b"',
    'classDiagram\n  A --> B : "a<b"',
    'stateDiagram-v2\n  A --> B : "a<b"',
    'erDiagram\n  A ||--o{ B : "a<b"',
    'mindmap\n  root["a<b"]',
    'pie title "a<b"\n  "x" : 1',
    'quadrantChart\n  x-axis "a<b" --> "c"',
    'xychart-beta\n  title "a<b"\n  bar [1]',
    'requirementDiagram\n  requirement r {\n    text: "a<b"\n  }',
    'kanban\n  col["a<b"]',
    'block-beta\n  a["a<b"]',
    'architecture-beta\n  service a(server)["a<b"]',
    'gitGraph\n  commit id: "a<b"',
    'C4Context\n  Person(p, "a<b")',
    'C4Container\n  Person(p, "a<b")',
    'treemap-beta\n  "a<b": 1',
    'packet-beta\n  0-1: "a<b"',
    'journey\n  title "a<b"',
    'timeline\n  title "a<b"',
    'gantt\n  title "a<b"',
    'treeView-beta\n  "a<b"',
    'ishikawa-beta\n  "a<b"',
  ]) {
    assert.notEqual(
      escapeLabelAngles(source, mermaid.detectType(source)),
      source,
      source,
    );
  }
});
