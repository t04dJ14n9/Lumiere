import test from "node:test";
import assert from "node:assert/strict";
import { propertyChanges } from "../../../src/markdown/properties";

function set(source: string, value: string[]): string {
  const changes = propertyChanges(source, { type: "set", key: "tags", value });
  assert.ok(changes, `Rejected set on ${JSON.stringify(source)}`);
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    source =
      source.slice(0, change.from) + change.insert + source.slice(change.to);
  }
  return source;
}

test("a comment line after a list stays there and the list stays a block list", () => {
  for (const eol of ["\n", "\r\n"]) {
    for (const [dash, comment] of [
      ["  - ", "# 状态"],
      ["- ", "# end"],
      ["  - ", "  # indented"],
    ]) {
      for (const next of [["status: x"], []]) {
        const note = (...items: string[]) =>
          ["---", "tags:", ...items, comment, ...next, "---", ""].join(eol);
        const source = note(`${dash}a`);
        assert.equal(set(source, ["a", "c"]), note("  - a", "  - c"));
        assert.equal(set(source, []), note());
      }
    }
  }
});
