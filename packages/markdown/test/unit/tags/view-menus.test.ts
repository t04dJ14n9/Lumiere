import test from "node:test";
import assert from "node:assert/strict";
import { contributions } from "../../../scripts/contributions";
import {
  NESTED_CONTEXT,
  SORT_COMMANDS,
  SORT_CONTEXTS,
  SORT_ORDERS,
  VIEW_ID,
} from "../../../src/plugins/tags/tree";

test("Tags view title exposes sort and nested toggles", async () => {
  const generated = await contributions();
  const actions = generated.menus["view/title"] ?? [];
  const enableNested = actions.find(
    (action) => action.command === "vscodian.markdown.tags.enableNested",
  );
  const disableNested = actions.find(
    (action) => action.command === "vscodian.markdown.tags.disableNested",
  );
  assert.ok(enableNested);
  assert.ok(disableNested);
  for (const order of SORT_ORDERS) {
    const sort = actions.find(
      (action) => action.command === SORT_COMMANDS[order],
    );
    assert.ok(sort, order);
    assert.ok(sort.when.includes(`view == ${VIEW_ID}`));
    assert.ok(sort.when.endsWith(`&& ${SORT_CONTEXTS[order]}`));
  }
  assert.ok(enableNested.when.includes(`!${NESTED_CONTEXT}`));
  assert.ok(disableNested.when.includes(NESTED_CONTEXT));
});
