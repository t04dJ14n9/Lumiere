// WebKit on the iPad centres the value of a browser's own date input, so a
// property's date sat far to the right of its other values. A date is drawn
// as text now, which starts where they do.
import test from "node:test";
import assert from "node:assert/strict";
import { renderProperties } from "./sheet-html";

test("a date property's value starts at the left, as its other values do", () => {
  const html = renderProperties(
    "---\ndue: 2024-05-02\nat: 2024-05-02T09:07\n---\n",
  );
  assert.doesNotMatch(html, /<input[^>]*type="(date|datetime-local)"/);
  assert.equal(html.match(/data-date-field/g)?.length, 2);
});
