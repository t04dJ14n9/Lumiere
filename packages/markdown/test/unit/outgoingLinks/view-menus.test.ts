import test from "node:test";
import assert from "node:assert/strict";
import { contributions } from "../../../scripts/contributions";
import {
  SORT_ALPHABETICAL_CONTEXT,
  SORT_ALPHABETICAL_REVERSE_CONTEXT,
  SORT_DOCUMENT_CONTEXT,
  SORT_MODIFIED_CONTEXT,
  SORT_MODIFIED_REVERSE_CONTEXT,
  VIEW_ID,
} from "../../../src/plugins/outgoingLinks/tree";

test("Forward links view title exposes the sort order cycle", async () => {
  const generated = await contributions();
  const actions = generated.menus["view/title"] ?? [];
  const byCommand = Object.fromEntries(
    actions
      .filter((action) =>
        String(action.command).startsWith(
          "vscodian.markdown.outgoingLinks.sortBy",
        ),
      )
      .map((action) => [action.command, action]),
  );
  assert.equal(Object.keys(byCommand).length, 5);
  assert.ok(
    byCommand["vscodian.markdown.outgoingLinks.sortByDocument"]?.when.includes(
      SORT_DOCUMENT_CONTEXT,
    ),
  );
  assert.ok(
    byCommand[
      "vscodian.markdown.outgoingLinks.sortByAlphabetical"
    ]?.when.includes(SORT_ALPHABETICAL_CONTEXT),
  );
  assert.ok(
    byCommand[
      "vscodian.markdown.outgoingLinks.sortByAlphabeticalReverse"
    ]?.when.includes(SORT_ALPHABETICAL_REVERSE_CONTEXT),
  );
  assert.ok(
    byCommand[
      "vscodian.markdown.outgoingLinks.sortByModifiedTime"
    ]?.when.includes(SORT_MODIFIED_CONTEXT),
  );
  assert.ok(
    byCommand[
      "vscodian.markdown.outgoingLinks.sortByModifiedTimeReverse"
    ]?.when.includes(SORT_MODIFIED_REVERSE_CONTEXT),
  );
  for (const action of Object.values(byCommand)) {
    assert.ok(action.when.includes(`view == ${VIEW_ID}`));
  }
});
