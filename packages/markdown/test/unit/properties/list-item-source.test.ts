import test from "node:test";
import assert from "node:assert/strict";
import { propertyChanges } from "../../../src/markdown/properties";

function set(source: string, value: (string | number | null)[]): string {
  const changes = propertyChanges(source, { type: "set", key: "v", value });
  assert.ok(changes, `Rejected set on ${JSON.stringify(source)}`);
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    source =
      source.slice(0, change.from) + change.insert + source.slice(change.to);
  }
  return source;
}

// 1.10, 007 and a 19-digit ID cannot be written back from their parsed values.
const id = Number("1234567890123456789");

test("adding and removing list items keeps the other items' own text", () => {
  for (const eol of ["\n", "\r\n"]) {
    const note = (...lines: string[]) =>
      ["---", "v:", ...lines, "---", "正文"].join(eol);
    const items = ["  - 1.10", "  - 007", "  - 1234567890123456789", '  - "q"'];
    assert.equal(
      set(note(...items), [1.1, 7, id, "q", "x"]),
      note(...items, "  - x"),
    );
    assert.equal(
      set(note(...items), [1.1, id, "q"]),
      note(items[0]!, items[2]!, items[3]!),
    );
  }
});

test("a flow list and a single value keep their items' text as a block list", () => {
  assert.equal(
    set("---\nv: [1.10, 0x1F, 'a, b']\n---\n", [1.1, 31, "a, b", "x"]),
    "---\nv:\n  - 1.10\n  - 0x1F\n  - 'a, b'\n  - x\n---\n",
  );
  assert.equal(
    set("---\nv: 007\n---\n", [7, "x"]),
    "---\nv:\n  - 007\n  - x\n---\n",
  );
  assert.equal(
    set("---\nv: [1.10] # keep\n---\n", [1.1, "a, b"]),
    '---\nv: [1.10, "a, b"] # keep\n---\n',
  );
});

test("comments on and between list items stay with their items", () => {
  const source = "---\nv:\n  - a # first\n  # group\n  - b # second\n---\n";
  assert.equal(
    set(source, ["a", "b", "c"]),
    "---\nv:\n  - a # first\n  # group\n  - b # second\n  - c\n---\n",
  );
  assert.equal(set(source, ["b"]), "---\nv:\n  # group\n  - b # second\n---\n");
  assert.equal(set(source, ["a"]), "---\nv:\n  - a # first\n  # group\n---\n");
});

test("an empty item with a comment can be written again", () => {
  assert.equal(
    set("---\nv:\n  - a\n  - # todo\n---\n", ["a", null, "c"]),
    "---\nv:\n  - a\n  - null # todo\n  - c\n---\n",
  );
});

test("an item changed in place leaves later items' comments with them", () => {
  const note = (...lines: string[]) =>
    ["---", "v:", ...lines, "---", ""].join("\n");
  const b = ["  # about b", "  - b"];
  const c = ["  # about c", "  - c"];
  const source = note("  - a", ...b, ...c);
  assert.equal(set(source, ["a2", "b", "c"]), note("  - a2", ...b, ...c));
  assert.equal(
    set(source, ["a", "b2", "c"]),
    note("  - a", "  # about b", "  - b2", ...c),
  );
  assert.equal(
    set(source, ["a", "x", "b", "c"]),
    note("  - a", "  - x", ...b, ...c),
  );
  assert.equal(set(source, ["b", "c2"]), note(...b, "  # about c", "  - c2"));
});

test("repeated values keep their own text, in order", () => {
  assert.equal(
    set("---\nv:\n  - 1.0\n  - 1\n---\n", [1, 1, 1]),
    "---\nv:\n  - 1.0\n  - 1\n  - 1\n---\n",
  );
});
