import test from "node:test";
import assert from "node:assert/strict";
import type { BaseNoteEntry } from "../../../src/markdown/bases";
import { toCellValue } from "../../../src/markdown/bases/cells";
import { entryResolver } from "../../../src/markdown/bases/link-resolver";
import { DUNE_ENTRY, ENTRIES, snapshot, value, view } from "./vault";

/** One row per value of property `v`; `undefined` is a note without it. */
function rows(values: unknown[]): BaseNoteEntry[] {
  return values.map((v, index) => ({
    ...DUNE_ENTRY,
    path: `n${index}.md`,
    basename: `n${index}`,
    frontmatter: v === undefined ? {} : { v },
  }));
}

/** Each group of column `v` as its heading and the rows under it. */
function groups(values: unknown[], direction = "ASC"): string[] {
  const shown = view(
    {},
    { order: ["v"], groupBy: { property: "v", direction } },
    rows(values),
  );
  return shown.groups.map(({ key, rows: inside }) => {
    const heading =
      key!.kind === "null" ? "-" : "value" in key! ? key.value : key!.kind;
    return `${heading}: ${inside.map((row) => row.entry.basename).join(" ")}`;
  });
}

test("rows are grouped together when their values are ==", () => {
  assert.deepEqual(groups([1, "1", true]), ["1: n0 n1 n2"]);
  assert.deepEqual(groups(["Tom", ["Tom"]]), ["Tom: n0 n1"]);
  // The heading is the first value seen.
  assert.deepEqual(groups([["Tom"], "Tom"]), ["list: n0 n1"]);
  assert.deepEqual(groups(["[[z]]", "z"]), ["link: n0 n1"]);
  // Two spellings that resolve to one file.
  assert.deepEqual(groups(["[[n1]]", "[[N1]]"]), ["link: n0 n1"]);
  assert.deepEqual(groups(["2025-01-01", "2025-01-01T10:00"]), [
    "2025-01-01: n0 n1",
  ]);
  assert.deepEqual(groups([[1, 2], [3], ["1", "2"]]), [
    "list: n0 n2",
    "list: n1",
  ]);
  assert.deepEqual(groups(["a", "A"]), ["a: n0", "A: n1"]);
});

test("the group without a value is last in both directions", () => {
  assert.deepEqual(groups([true, undefined, false]), [
    "false: n2",
    "true: n0",
    "-: n1",
  ]);
  assert.deepEqual(groups([true, undefined, false], "DESC"), [
    "true: n0",
    "false: n2",
    "-: n1",
  ]);
});

test("a formula that does not parse is empty to summaries, groups and sorts", () => {
  const summary = (name: string) =>
    view(
      { formulas: { bad: "1 +" } },
      { order: ["formula.bad"], summaries: { "formula.bad": name } },
      rows([1, 2, 3, 4]),
    ).summaries["formula.bad"];
  assert.equal(summary("Filled"), "Empty");
  assert.equal(summary("Empty"), "Empty");
  const grouped = view(
    { formulas: { bad: "1 +" } },
    { groupBy: { property: "formula.bad" } },
  );
  assert.deepEqual(
    grouped.groups.map((group) => group.key),
    [{ kind: "null" }],
  );
});

test("a file column sorts by path", () => {
  const files = snapshot({ "b/a.md": "", "a/z.md": "" });
  const shown = view(
    {},
    { order: ["file"], sort: [{ property: "file" }] },
    files,
  );
  assert.deepEqual(
    shown.rows.map((row) => row.entry.path),
    ["a/z.md", "b/a.md"],
  );
});

test("a link's display that is no text is drawn by its own type", () => {
  const cell = (source: string) => {
    const resolve = entryResolver(ENTRIES);
    return toCellValue(value(source), {
      resolveLink: (linktext) => resolve(linktext, "Books/Dune.md"),
    });
  };
  const display = (source: string) => {
    const drawn = cell(source);
    return "display" in drawn ? drawn.display?.kind : undefined;
  };
  assert.equal(
    display('link("https://obsidian.md", icon("external-link"))'),
    "icon",
  );
  assert.equal(display("file.asLink(due)"), "date");
  assert.equal(display('file.asLink(html("<b>x</b>"))'), "html");
  assert.equal(display("file.asLink(3)"), "number");
  assert.equal(display('file.asLink("x")'), undefined);
  assert.equal(display('link("https://obsidian.md", "x")'), undefined);
  assert.equal(display('link("img/cover.png", 300)'), undefined);
});

test("two times of one day are two groups, which a plain date joins", () => {
  assert.deepEqual(
    groups(["2025-01-01T10:00", "2025-01-01T11:00", "2025-01-01"]),
    ["2025-01-01T10:00:00: n0 n2", "2025-01-01T11:00:00: n1"],
  );
  assert.deepEqual(
    groups(["2025-01-01", "2025-01-01T10:00", "2025-01-01T11:00"]),
    ["2025-01-01: n0 n1 n2"],
  );
});
