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

test("special letters are plain letters; a quoted phrase needs the whole of a pair", () => {
  assert.ok(matches("lodz", "\u0141\u00F3d\u017A"));
  assert.ok(matches("s", "\u00DF"));
  assert.ok(matches("stras", "Stra\u00DFe"));
  assert.ok(!matches('"stras"', "Stra\u00DFe"));
  assert.ok(matches('"strasse"', "Stra\u00DFe"));
  assert.ok(matches("match-case:ss", "\u00DF"));
  assert.ok(!matches("match-case:ss", "\u1E9E"));
  assert.ok(!matches("match-case:Ae", "\u00C6"));
  assert.ok(!matches("tag:#o", "#\u00F8"));
  const text = "die Stra\u00DFe";
  assert.deepEqual(
    searchVerdict(parseSearch("strasse"), { path: "Note.md", text }).details
      ?.rows,
    [{ text, offset: 4, marks: [{ from: 4, to: 10 }] }],
  );
});
