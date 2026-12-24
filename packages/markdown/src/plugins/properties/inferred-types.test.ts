import test from "node:test";
import assert from "node:assert/strict";
import { inferredPropertyTypes } from "./property-names";
import { renderProperties } from "./sheet-html";
import { propertyTypeChoices } from "./row-menu";

test("each name takes the kind of its first value in the vault, whatever its case", () => {
  assert.deepEqual(
    inferredPropertyTypes([
      { Due: null, 次数: 3, title: "text first", meta: { a: 1 } },
      { due: "2026-01-02", title: "2026-01-02", done: false },
      undefined,
      { due: "later", seen: ["a"] },
    ]),
    { 次数: "number", due: "date", done: "checkbox", seen: "list" },
  );
});

test("only an empty property with no assigned type takes the vault's kind", () => {
  const html = renderProperties(
    "---\nDue:\ncount: soon\nat: ~\ntags:\n---\n",
    { at: "number" },
    {
      inferredTypes: {
        due: "date",
        count: "number",
        at: "datetime",
        tags: "checkbox",
      },
    },
  );
  assert.match(html, /data-property-input="Due" data-property-kind="date"/);
  assert.match(html, /data-property-kind="text">soon</);
  assert.match(html, /type="number" data-property-input="at"/);
  assert.match(html, /data-property-list="tags"/);
  assert.doesNotMatch(html, /metadata-property-warning-icon" role/);
});

test("the type menu names the vault's kind as the automatic one of an empty property", () => {
  const items = propertyTypeChoices(
    "due",
    {
      source: "current",
      set: () => true,
      inferredTypes: () => ({ due: "date" }),
    },
    null,
  );
  assert.equal(items[0]!.label, "Automatic (Date)");
});
