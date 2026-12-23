import test from "node:test";
import assert from "node:assert/strict";
import type { Context } from "@workshop/core";
import { fieldSuggestions } from "../../../src/plugins/suggest/field";
import { linkSuggestion } from "../../../src/plugins/links/suggestions";

function context(asked: unknown[]) {
  return {
    bail: (_name: string, at: Parameters<typeof linkSuggestion>[0]) =>
      linkSuggestion(at),
    rpc: {
      call: async (_protocol: unknown, _method: string, params: unknown) => {
        asked.push(params);
        return [
          { label: "Note", detail: "Note.md", insert: "Note" },
          {
            label: "a block",
            detail: "Note.md",
            insert: "Note#^1",
            blockId: {},
          },
        ];
      },
    },
  } as unknown as Context;
}

test("a field's [[ takes the editor's link list, finishing the link on Enter but not on Tab", async () => {
  const asked: unknown[] = [];
  const items = await fieldSuggestions(context(asked), "[[No", 4);
  assert.deepEqual(asked, [{ kind: "link", query: "No", wikilinks: true }]);
  assert.deepEqual(items, [
    {
      label: "Note",
      detail: "Note.md",
      enter: { text: "[[Note]]", caret: 8 },
      tab: { text: "[[Note", caret: 6 },
    },
  ]);
});

test("text with no link being typed asks for nothing", async () => {
  const asked: unknown[] = [];
  assert.deepEqual(await fieldSuggestions(context(asked), "[[Note]]", 8), []);
  assert.deepEqual(asked, []);
});
