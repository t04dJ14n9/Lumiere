import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { switcherItems } from "../../../src/plugins/quickSwitcher/ranking";
import { memoryVaults } from "../views/fakes";

const NOTES = {
  "Project Plan.md": "---\naliases: [Roadmap]\n---\n[[Someday]]",
  "notes/Planning.md": "",
  "Daily.md": "[[Someday]] [[someday]]",
  "image.png": "",
};
const QUERIES = ["", "plan", "road", "some", "daily", "img", "zzz", "Project"];

/** How many times the switcher listed the index's files. */
function countingFiles(index: ReturnType<typeof memoryVaults>["index"]) {
  const counter = { listed: 0 };
  const files = index.files.bind(index);
  index.files = () => {
    counter.listed++;
    return files();
  };
  return counter;
}

const results = (index: Parameters<typeof switcherItems>[0]) =>
  QUERIES.map((query) => switcherItems(index, query));

test("the candidates are made once while the vault stands still, not on every keystroke", () => {
  const { index } = memoryVaults(NOTES);
  const counter = countingFiles(index);
  switcherItems(index, "");
  const afterFirst = counter.listed;
  for (const query of ["p", "pl", "pla", "plan"]) {
    switcherItems(index, query);
  }
  // Each query still checks whether a note of that name exists; the
  // candidates themselves are not listed again.
  assert.equal(counter.listed - afterFirst, 4);
  switcherItems(index, "");
  assert.equal(counter.listed - afterFirst, 4);
});

test("a typing pause in a note that changes no file, alias or link keeps the candidates", () => {
  const { index } = memoryVaults(NOTES);
  const counter = countingFiles(index);
  switcherItems(index, "");
  const first = counter.listed;
  index.setMetadata("Daily.md", metadata("words [[Someday]] [[someday]]"));
  switcherItems(index, "");
  assert.equal(counter.listed, first);
});

test("what the vault changes shows in the next keystroke, as a fresh switcher would list it", () => {
  const { index } = memoryVaults(NOTES);
  const fresh = () => {
    const other = memoryVaults(NOTES).index;
    return other;
  };
  assert.deepEqual(results(index), results(fresh()));

  // A new file, an alias, a link to a note that is not there, a new time.
  const mirror = fresh();
  for (const target of [index, mirror]) {
    target.upsertFile({
      uri: "memory:///vault/Fresh%20Note.md",
      path: "Fresh Note.md",
      mtime: 9,
      size: 1,
    });
    target.setMetadata("Fresh Note.md", metadata("[[Brand New]]"));
    target.setMetadata(
      "notes/Planning.md",
      metadata("---\naliases: [Scheme]\n---\n"),
    );
    target.upsertFile({
      uri: "memory:///vault/Daily.md",
      path: "Daily.md",
      mtime: 20,
      size: 1,
    });
  }
  const queries = [...QUERIES, "fresh", "scheme", "brand"];
  const listed = (target: typeof index) =>
    queries.map((query) => switcherItems(target, query));
  assert.deepEqual(listed(index), listed(mirror));
  assert.ok(
    listed(index)
      .flat()
      .some((item) => item.label === "Brand New"),
    "the new unresolved link is offered",
  );
});

test("the unsupported-files option does not reuse the other option's candidates", () => {
  const { index } = memoryVaults({ ...NOTES, "data.bin": "" });
  const without = switcherItems(index, "data");
  const withAll = switcherItems(index, "data", { showUnsupportedFiles: true });
  assert.ok(!without.some((item) => item.label === "data.bin"));
  assert.ok(withAll.some((item) => item.label === "data.bin"));
  assert.deepEqual(switcherItems(index, "data"), without);
});
