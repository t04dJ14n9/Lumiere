import assert from "node:assert/strict";
import test from "node:test";
import { findMatches } from "../../markdown/search/evaluate";
import { resultDetails } from "./match-lines";
import { matchRow } from "./protocol";
import { ROW_TEXT_LIMIT } from "./limits";

const details = (query: string, text: string, path = "Note.md") =>
  resultDetails(findMatches(query)({ path, text })!, "markdown");

test("stretches that overlap or touch are marked and counted once", () => {
  const found = details("report port rep ort", "reportreport port");
  assert.equal(found.count, 2);
  assert.deepEqual(found.rows?.[0]?.marks, [
    { from: 0, to: 12 },
    { from: 13, to: 17 },
  ]);
});

test("path, tag and property terms add no row of text", () => {
  const note = "---\nstatus: done\n---\nnotes done";
  assert.equal(details("path:Note", note).rows, undefined);
  assert.equal(details("-meeting", note).rows, undefined);
  assert.deepEqual(
    details("[status:done]", note).rows?.map((row) => row.property),
    ["status"],
  );
});

test("match-case and ignore-case change what is marked", () => {
  const text = "Foo foo";
  assert.equal(details("match-case:Foo", text).count, 1);
  assert.equal(details("match-case:(ignore-case:foo Foo)", text).count, 2);
});

test("a row of a huge match, and a huge property value, stay in bounds", () => {
  const text = `a${"x\n".repeat(ROW_TEXT_LIMIT)}b`;
  const [spanning] = details("/a[\\s\\S]*b/", text).rows!;
  assert.ok(spanning!.text.length <= ROW_TEXT_LIMIT + 6);
  assert.ok(spanning!.text.endsWith("..."));
  matchRow.parse(spanning);
  const long = "v".repeat(ROW_TEXT_LIMIT + 5);
  const [property] = details("[a:v]", `---\na: ${long}\n---\n`).rows!;
  matchRow.parse(property);
});
