import test from "node:test";
import assert from "node:assert/strict";
import { defaultLocalOptions } from "../../../src/plugins/graph/local-options";
import { layoutKey } from "../../../src/webview/graph/local-layout";
import { readLocalState } from "../../../src/webview/graph/local-persist";

test("the pane's saved Filters come back in range; positions are not kept", () => {
  const camera = { x: 1, y: 2, ratio: 1, angle: 0 };
  assert.deepEqual(
    readLocalState({
      options: { depth: 9, tags: true, search: 4, neighbors: "yes" },
      filtersOpen: true,
      camera,
      positions: { "A.md": { x: 0, y: 0 } },
    }),
    {
      options: { ...defaultLocalOptions(1), depth: 5, tags: true },
      filtersOpen: true,
      camera,
    },
  );
  assert.deepEqual(readLocalState(undefined), { filtersOpen: false });
  assert.deepEqual(readLocalState({ camera: { x: 1 } }), {
    filtersOpen: false,
  });
});

test("a drawing is laid out again when its focus or its nodes change, not otherwise", () => {
  const snapshot = (focusId: string, ids: string[]) => ({
    scopeId: "vault",
    generation: 1,
    focusId,
    completeness: "ready" as const,
    nodes: ids.map((id) => ({
      id,
      title: id,
      kind: "note" as const,
      color: "#000000",
      focus: id === focusId,
      indexing: false,
    })),
    edges: [],
  });
  const drawn = layoutKey(snapshot("A.md", ["A.md", "B.md"]));
  assert.equal(layoutKey(snapshot("A.md", ["B.md", "A.md"])), drawn);
  assert.notEqual(layoutKey(snapshot("B.md", ["A.md", "B.md"])), drawn);
  assert.notEqual(layoutKey(snapshot("A.md", ["A.md", "C.md"])), drawn);
});
