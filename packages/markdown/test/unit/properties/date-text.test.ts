import test from "node:test";
import assert from "node:assert/strict";
import {
  frontmatter,
  matchesPropertyKind,
  propertyInput,
} from "../../../src/markdown/properties";
import { inferPropertyKind } from "../../../src/markdown/properties/types";
import { renderProperties } from "../../../src/plugins/properties/sheet-html";

test("a space before the time still reads as date and time, and shows in that control", () => {
  for (const text of ["2024-01-01 10:00", "2024-01-01 10:00:30"]) {
    assert.equal(inferPropertyKind("at", text), "datetime", text);
    assert.equal(matchesPropertyKind("datetime", text), true, text);
  }
  const source = "---\r\nat: 2024-01-01 10:00\r\n---\r\n";
  assert.equal(frontmatter(source)?.values?.at, "2024-01-01 10:00");
  assert.match(
    renderProperties(source),
    /data-property-input="at" data-property-kind="datetime"[^>]* data-value="2024-01-01 10:00"/,
  );
});

test("what only looks like a date stays visible as text", () => {
  for (const text of [
    "2024-13-45",
    "2025-02-29",
    "2024-01-01 24:00",
    "2024-04-31T10:00",
    "2024-01-01  10:00",
  ]) {
    assert.equal(inferPropertyKind("at", text), "text", text);
    assert.match(
      renderProperties(`---\nat: "${text}"\n---\n`),
      /data-property-kind="text">/,
      text,
    );
  }
  assert.equal(inferPropertyKind("at", "2024-02-29"), "date");
  assert.equal(propertyInput("date", "2024-13-45"), undefined);
});
