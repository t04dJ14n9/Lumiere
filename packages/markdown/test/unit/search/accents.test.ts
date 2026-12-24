import test from "node:test";
import assert from "node:assert/strict";
import { compileSearch } from "../../support/compile-search";
import { parseSearch } from "../../../src/markdown/search/query";
import { searchVerdict } from "../../../src/workers/search-worker";

const matches = (query: string, text: string, path = "Note.md") =>
  compileSearch(query)({ path, text });

test("words and quoted phrases ignore accents, either way round", () => {
  assert.ok(matches("resume", "Résumé sent."));
  assert.ok(matches('"resume"', "Résumé sent."));
  assert.ok(matches("Résumé", "resume sent."));
  // Written as a letter and a combining mark.
  assert.ok(matches('"resume"', "Re\u0301sume\u0301 sent."));
  assert.ok(matches("match-case:Resume", "Résumé"));
  assert.ok(!matches("match-case:resume", "Résumé"));
  assert.ok(matches("cafe", "", "Café.md"));
  assert.ok(matches("[resume:cafe]", "---\nrésumé: Café\n---\n"));
});

test("marks that make another kana, and regular expressions, keep them", () => {
  assert.ok(!matches("か", "が"));
  assert.ok(!matches("/resume/", "Résumé"));
});

test("match rows mark the accented word as written", () => {
  const text = "Un re\u0301sume\u0301 ici";
  assert.deepEqual(
    searchVerdict(parseSearch("resume"), { path: "Note.md", text }).details
      ?.rows,
    [{ text, offset: 3, marks: [{ from: 3, to: 11 }] }],
  );
});
