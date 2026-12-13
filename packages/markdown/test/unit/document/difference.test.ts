import test from "node:test";
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { difference } from "../../../src/shared/document/wire";

test("difference round-trips identical and empty rewrites", () => {
  assert.equal(
    difference("same", "same")
      .apply(Text.of(["same"]))
      .toString(),
    "same",
  );
  assert.equal(difference("", "a").apply(Text.empty).toString(), "a");
  assert.equal(
    difference("a", "")
      .apply(Text.of(["a"]))
      .toString(),
    "",
  );
});

test("an insert above a table and a later cell edit keep carets in the untouched cell", () => {
  const before =
    "para\n\n| a   |  b  |   c |\n| --- | :-: | --: |\n| 1A  |  2  |   3 |\n| 4   |  5  |   6 |\n\nafter\n";
  const after =
    "para\nnew first line\n\n| a   |  b  |   c |\n| --- | :-: | --: |\n| 1A  |  2  |   3 |\n| 4   |  five  |   6 |\n\nafter\n";
  const changes = difference(before, after);
  assert.equal(changes.apply(Text.of(before.split("\n"))).toString(), after);

  const hunks: { from: number; to: number; insert: string }[] = [];
  changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    hunks.push({ from, to, insert: inserted.toString() });
  });
  assert.deepEqual(hunks, [
    { from: 5, to: 5, insert: "new first line\n" },
    { from: 75, to: 76, insert: "five" },
  ]);

  const caret = before.indexOf("1A");
  const mapped = changes.mapPos(caret, 1);
  assert.equal(after.slice(mapped, mapped + 2), "1A");
  assert.notEqual(mapped, after.indexOf("five") + 4);
});

test("emoji at the start still replaces as one character span", () => {
  assert.equal(
    difference("🧠 note", "🧡 note")
      .apply(Text.of(["🧠 note"]))
      .toString(),
    "🧡 note",
  );
});

test("a rewrite whose unique headings grow in width stays quick", () => {
  const count = 1500;
  const heading = (n: number) => `# ${"x".repeat(n)}${n}`;
  const before = Array.from(
    { length: count },
    (_, n) => `${heading(n)}\n- [ ] item`,
  ).join("\n");
  const after = before.replaceAll("- [ ]", "- [x]");
  const started = performance.now();
  const changes = difference(before, after);
  const elapsed = performance.now() - started;
  assert.equal(changes.apply(Text.of(before.split("\n"))).toString(), after);
  assert.ok(elapsed < 500, `difference took ${Math.round(elapsed)} ms`);
});

test("random rewrites of repeated and unique lines round-trip", () => {
  let seed = 7;
  const next = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  const alphabet = ["", "a", "b", "- [ ] item", "| x | y |", "# h1", "tail"];
  for (let round = 0; round < 300; round++) {
    const lines = Array.from({ length: 1 + next(40) }, (_, n) =>
      next(3) === 0 ? `unique ${round} ${n}` : alphabet[next(alphabet.length)]!,
    );
    const before = lines.join("\n");
    const edited = [...lines];
    for (let step = 0, steps = 1 + next(6); step < steps; step++) {
      const at = next(edited.length + 1);
      const roll = next(3);
      if (roll === 0) {
        edited.splice(at, 0, alphabet[next(alphabet.length)]!);
      } else if (roll === 1) {
        edited.splice(at, 1);
      } else {
        edited[at % Math.max(edited.length, 1)] = `edit ${round} ${step}`;
      }
    }
    const after = edited.join("\n");
    assert.equal(
      difference(before, after)
        .apply(Text.of(before.split("\n")))
        .toString(),
      after,
      `round ${round}`,
    );
  }
});
