import test from "node:test";
import assert from "node:assert/strict";
import { linkedLines, unlinkedLines } from "../../../src/markdown/mentions";

test("linked lines give one trimmed context line per link to the target", () => {
  const text = [
    "---",
    'up: "[[Target]]"',
    "---",
    "  First [[Target]] and [[Other]].",
    "Second ![[Target#Part|alias]] and [t](Target.md)",
  ].join("\n");
  const lines = linkedLines(text, (linkpath) =>
    /^target(\.md)?$/i.test(linkpath),
  );
  assert.deepEqual(
    lines.map(({ line, text }) => [line, text]),
    [
      [1, 'up: "[[Target]]"'],
      [3, "First [[Target]] and [[Other]]."],
      [4, "Second ![[Target#Part|alias]] and [t](Target.md)"],
      [4, "Second ![[Target#Part|alias]] and [t](Target.md)"],
    ],
  );
  assert.equal(
    text.slice(lines[0]!.offset, lines[0]!.offset + 10),
    "[[Target]]",
  );
});

test("linked lines tell the target check which syntax wrote each link", () => {
  const seen: [string, string][] = [];
  linkedLines("[[Note]] [m](chapter%231.md)", (linkpath, syntax) => {
    seen.push([linkpath, syntax]);
    return false;
  });
  assert.deepEqual(seen, [
    ["Note", "wikilink"],
    ["chapter#1.md", "markdown"],
  ]);
});

test("unlinked mentions match whole words, any case, outside links and properties", () => {
  const text = [
    "---",
    "title: Project Atlas",
    "---",
    "Atlas is mentioned. atlases is not.",
    "Linked [[Atlas]] is skipped, [atlas](Atlas.md) too.",
    "The alias Big Map counts; so does ATLAS.",
  ].join("\n");
  const lines = unlinkedLines(text, ["Atlas", "Big Map"]);
  assert.deepEqual(
    lines.map(({ line, col }) => [line, col]),
    [
      [3, 0],
      [5, 10],
      [5, 34],
    ],
  );
  assert.deepEqual(unlinkedLines(text, ["", " "]), []);
});

test("long context lines are cut around the mention", () => {
  const text = `${"x ".repeat(200)}Target${" y".repeat(200)}`;
  const [line] = unlinkedLines(text, ["Target"]);
  assert.ok(line!.text.length <= 202);
  assert.ok(line!.text.includes("Target"));
  assert.ok(line!.text.startsWith("…") && line!.text.endsWith("…"));
});

test("extraContext surrounds the match with adjacent lines", () => {
  const text = ["alpha", "see [[Target]] here", "omega"].join("\n");
  const [only] = linkedLines(text, (linkpath) => /^target$/i.test(linkpath), {
    extraContext: true,
  });
  assert.equal(only?.text, "see [[Target]] here");
  assert.equal(only?.before, "alpha");
  assert.equal(only?.after, "omega");
  const [plain] = linkedLines(text, (linkpath) => /^target$/i.test(linkpath));
  assert.equal(plain?.before, undefined);
  assert.equal(plain?.after, undefined);
});

test("a Han or kana name is mentioned inside running text, and so is a Latin one beside it", () => {
  const found = (text: string, name: string) =>
    unlinkedLines(text, [name]).map((line) => line.col);
  assert.deepEqual(found("今天讨论了项目计划的进度。", "项目计划"), [5]);
  assert.deepEqual(found("関連は東京大学です", "東京大学"), [3]);
  assert.deepEqual(found("这个API很好", "api"), [2]);
  assert.deepEqual(found("看API2和xAPI", "API"), []);
  assert.deepEqual(found("第API章", "第API章"), [0]);
  // One character would match nearly every line: it stays a word of its own.
  assert.deepEqual(found("我的书，书。", "书"), [4]);
});
