import assert from "node:assert/strict";
import { test } from "node:test";
import { undescribedSettings } from "../../scripts/contributions";

test("a contributed setting needs a description: blank text does not count, Markdown text does", () => {
  assert.deepEqual(
    undescribedSettings({
      configuration: [
        {
          properties: {
            "a.none": { type: "boolean" },
            "a.plain": { description: "Text." },
            "a.blank": { description: "  " },
            "a.markdown": { markdownDescription: "**Text.**" },
          },
        },
      ],
    }),
    ["a.none", "a.blank"],
  );
});
