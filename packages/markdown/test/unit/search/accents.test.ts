import test from "node:test";
import assert from "node:assert/strict";
import { compileSearch } from "../../../src/markdown/search/evaluate";
import { extractMatchLines } from "../../../src/plugins/search/match-lines";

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
  assert.deepEqual(extractMatchLines("Un re\u0301sume\u0301 ici", "resume"), [
    {
      text: "Un re\u0301sume\u0301 ici",
      offset: 0,
      mark: { from: 3, to: 11 },
    },
  ]);
});
