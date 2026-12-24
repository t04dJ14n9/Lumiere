import test from "node:test";
import assert from "node:assert/strict";
import {
  COVER,
  DUNE_ENTRY,
  entryAt,
  results,
  show,
  snapshot,
  value,
  view,
} from "./vault";

const check = (
  rows: readonly (readonly [string, string])[],
  run?: Parameters<typeof results>[1],
) => assert.deepEqual(results(rows, run), rows);

test("the ten results that would surprise", () => {
  check([
    ['date("2025-01-31") + "1M"', "2025-03-03"],
    ['date("2025-01-31") + "1D"', "2025-01-311D"],
    ['foo + "1d"', "1d"],
    ["!foo", "empty"],
    ['"" == 0', "true"],
    ["today() == now()", "true"],
    ["[1] == 1", "true"],
    ['"Hello".startsWith("he")', "false"],
    ['"Hello".contains("he")', "true"],
    ['link("Alien").linksTo(file("Alien"))', "true"],
  ]);
});

test("file fields", () => {
  const dune = [
    ["file.name", "Dune"],
    ["file.basename", "Dune"],
    ["file.fullname", "Dune.md"],
    ["file.ext", "md"],
    ["file.path", "Books/Dune.md"],
    ["file.folder", "Books"],
    ["file.size", "1234"],
    ["file.mtime", "2025-03-15T18:05:07"],
    ["file.tags", "[#inline/sub,#book,#sci/fi]"],
    [
      "file.links",
      "[[[Alien|Alien]],[[Alien|the alien]],[[Alien|Alien]],[[Alien#Ch 1|Alien > Ch 1]],[[Nowhere|Nowhere]],[[cover.png|cover.png]]]",
    ],
    ["file.embeds", "[[[cover.png|cover.png]]]"],
    ["file.file", "Books/Dune.md"],
    ["File.Name", "Dune"],
    ["file.foo", 'Error: Cannot find "foo" on type File'],
  ] as const;
  check(dune);
  check(
    [
      ["file.name", "cover.png"],
      ["file.basename", "cover"],
      ["file.fullname", "cover.png"],
      ["file.ext", "png"],
      ["file.folder", "img"],
      ["file.size", "20480"],
      ["file.tags", "[]"],
      ["file.links", "[]"],
      ["file.backlinks", "[[[Books/Dune.md|Dune]]]"],
      ["file.properties", "{}"],
      ["file.properties.price", "empty"],
      ["price", "empty"],
      ['file.hasProperty("price")', "false"],
      ['file.hasTag("book")', "false"],
      ['file.inFolder("img")', "true"],
    ],
    { entry: COVER },
  );
  check([["file.folder", "/"]], { entry: entryAt("Alien.md") });
  check([["file.ext", "png"]], { entry: { ...COVER, extension: "PNG" } });
});

test("tags come from the body, then the tags property; links from properties first", () => {
  const [entry] = snapshot({
    "a.md": [
      "---",
      'Tags: "a,b"',
      "tag: ignored",
      'up: "[[Up]]"',
      'also: ["[see](Other%20note.md)", "text [[No]]"]',
      "---",
      "#book #Book [web](https://e.com) [[Body]] [[a]]",
    ].join("\n"),
  });
  assert.deepEqual(entry!.tags, ["#book", "#Book", "#a,b"]);
  assert.deepEqual(entry!.links, ["Up", "Other note.md", "Body", "a"]);
  assert.deepEqual(entry!.linkLabels, { "1": "see" });
  assert.deepEqual(entry!.backlinks, ["a.md"]);
  const [spaced] = snapshot({ "a.md": "---\ntags: a, b\n---\n" });
  assert.deepEqual(spaced!.tags, []);
});

test("a property's type comes from its value", () => {
  const kind = (raw: unknown) =>
    value("p", { entry: { ...DUNE_ENTRY, frontmatter: { p: raw } } }).kind;
  const rows: [unknown, string][] = [
    [1, "number"],
    [true, "boolean"],
    [[1], "list"],
    [{ a: 1 }, "object"],
    [null, "null"],
    ["[[Alien]]", "link"],
    ["[[a]] [[b]]", "link"],
    ["https://a.b", "url"],
    ["mailto:a@b.c", "url"],
    ["re:view", "url"],
    ["TODO:fix", "url"],
    ["C:\\x", "url"],
    ["javascript:alert(1)", "string"],
    ["data:text/plain,a", "string"],
    ["http://", "string"],
    ["2025-01-31", "date"],
    ["2025-01-31 10:20", "date"],
    ["2025-01-31T10:20:30.5+08:00", "date"],
    ["see [[Alien]]", "string"],
    ["[x](Alien.md)", "string"],
    ["![[cover.png]]", "string"],
    ["20250101", "string"],
    ["5", "string"],
    ["", "string"],
  ];
  assert.deepEqual(
    rows.map(([raw]) => [raw, kind(raw)]),
    rows,
  );
  // A text written in a formula stays text.
  assert.equal(value('"2025-01-31"').kind, "string");
  assert.equal(value('"[[Alien]]"').kind, "string");
});

test("where names come from", () => {
  check([
    ["price", "10"],
    ["note.price", "10"],
    ['note["price"]', "10"],
    ["PRICE", "10"],
    ["note.Price", "10"],
    ["missing", "empty"],
    ["missing.bar", "empty"],
    ["formula.nope", 'Error: Cannot find "nope" on type Formulas'],
    ['formula["nope"]', 'Error: Cannot find "nope" on type Formulas'],
    ["tags", "[#book,#sci/fi]"],
  ]);
  check(
    [
      ["formula.Double", "20"],
      ["formula.loop", "Error: Infinite loop detected in formula"],
      ["formula.broken", "empty"],
    ],
    {
      formulas: {
        double: "price * 2",
        loop: "formula.pool",
        pool: "formula.loop",
        broken: "1 +",
      },
    },
  );
  const names = {
    entry: {
      ...DUNE_ENTRY,
      frontmatter: { file: 1, "my-prop": 2, 价格: 3, "a b": 4, my: 9 },
    },
  };
  check(
    [
      ["note.file", "1"],
      ["价格 + 1", "4"],
      ['note["my-prop"]', "2"],
      ['note["a b"]', "4"],
      ["my-prop", "empty"],
    ],
    names,
  );
});

test("this", () => {
  const run = {
    entry: {
      ...DUNE_ENTRY,
      frontmatter: { author: "[[Alien]]", paths: ["Alien.md"] },
    },
    thisEntry: entryAt("Alien.md"),
  };
  check(
    [
      ["this.file.name", "Alien"],
      ["this.price", "4"],
      ["this.note.price", "4"],
      ["author == this", "true"],
      ["this == author", "true"],
      ["file.hasLink(this)", "true"],
      ["[author].contains(this)", "true"],
      ["paths.contains(this)", "true"],
      ["[this.file].contains(this)", "false"],
      ["this.file == this", "false"],
      ["this.file.file == this.file", "true"],
    ],
    run,
  );
  check([["file.hasLink(this)", "false"]], {
    entry: entryAt("Alien.md"),
    thisEntry: DUNE_ENTRY,
  });
});

test("toString", () => {
  check([
    ["(123).toString()", "123"],
    ["true.toString()", "true"],
    ["foo.toString()", "null"],
    ['[1,[2,"a"],foo].toString()', "1, 2, a, null"],
    ["obj.toString()", '{"a":"1","b":"x"}'],
    ["file.toString()", "Books/Dune.md"],
    ["rel.toString()", "[[Alien]]"],
    ["alias.toString()", "[[Alien|the alien]]"],
    ['date("2025-01-01").toString()', "2025-01-01"],
    ['date("2025-01-01 10:00").toString()', "2025-01-01T10:00:00"],
    ['duration("90m").toString()', "2 hours"],
    ["/a/.toString()", "/a/"],
  ]);
});

test("truthiness", () => {
  const falsy = [
    "foo",
    "false",
    "0",
    "0/0",
    '""',
    "[]",
    "file.properties.filter(false)",
    'duration("0d")',
    "nope()",
  ];
  const truthy = [
    '"false"',
    "1",
    "-1",
    "[false]",
    'date("2025-01-01")',
    'link("x")',
    "file",
    "/a/",
  ];
  assert.deepEqual(
    falsy.map((source) => show(`if(${source}, "y", "n")`)),
    falsy.map((source) => (source === "nope()" ? show(source) : "n")),
  );
  assert.deepEqual(
    truthy.map((source) => show(`if(${source}, "y", "n")`)),
    truthy.map(() => "y"),
  );
});

test("isType and isEmpty", () => {
  check([
    ['foo.isType("null")', "true"],
    ['n5.isType("number")', "false"],
    ['n5.isType("STRING")', "true"],
    ['rel.isType("link")', "true"],
    ['rel.isType("string")', "true"],
    ['url.isType("url")', "true"],
    ['url.isType("string")', "true"],
    ['file.isType("file")', "true"],
    ['list.isType("list")', "true"],
    ['obj.isType("object")', "true"],
    ['(1).isType("any")', "true"],
    ['(1).isType("foo")', "false"],
    ["foo.isEmpty()", "true"],
    ['"".isEmpty()', "true"],
    ['" ".isEmpty()', "false"],
    ["(5).isEmpty()", "false"],
    ["today().isEmpty()", "false"],
    ["[].isEmpty()", "true"],
    ["[foo].isEmpty()", "false"],
    ["obj.isEmpty()", "false"],
    ["rel.isEmpty()", "false"],
    ["true.isEmpty()", 'Error: Cannot find function "isEmpty" on type Boolean'],
    ["file.isEmpty()", 'Error: Cannot find function "isEmpty" on type File'],
    [
      'duration("1d").isEmpty()',
      'Error: Cannot find function "isEmpty" on type Duration',
    ],
  ]);
});

test("objects are values of their own", () => {
  check([
    ["obj.keys()", '["a","b"]'],
    ["obj.values()", '[1,"x"]'],
    ["obj.isEmpty()", "false"],
    ["obj.b", "x"],
    ['obj["A"]', "1"],
    ["obj.zz", "empty"],
    ["obj.map(value)", '[1,"x"]'],
    ["obj.map(key)", '["a","b"]'],
    ['obj.filter(key == "a")', '{"a":"1"}'],
    ["file.properties.price", "10"],
    ['file.properties["obj"].a', "1"],
    ["file.properties.keys().length", "14"],
    ["file.properties.rel.asFile().properties.price", "4"],
  ]);
});

test("a base without filters or columns lists file names in natural order", () => {
  const entries = snapshot({
    "item10.md": "",
    "Item2.md": "",
    "b/item1.md": "",
  });
  const shown = view({}, {}, entries);
  assert.deepEqual(
    shown.columns.map((column) => [column.id, column.displayName]),
    [["file.name", "file name"]],
  );
  assert.deepEqual(
    shown.rows.map((row) => row.entry.basename),
    ["item1", "Item2", "item10"],
  );
});

test("a sort puts empty values last both ways, and ties in path order", () => {
  const entries = snapshot({
    "a.md": "---\nn: 2\ndone: true\n---\n",
    "b.md": "",
    "c.md": "---\nn: 10\ndone: false\n---\n",
    "d.md": "---\nn: 2\n---\n",
  });
  const order = (property: string, direction: string) =>
    view({}, { sort: [{ property, direction }] }, entries).rows.map(
      (row) => row.entry.basename,
    );
  assert.deepEqual(order("n", "ASC"), ["a", "d", "c", "b"]);
  assert.deepEqual(order("n", "DESC"), ["c", "a", "d", "b"]);
  // Beside a checkbox, empty counts as unchecked.
  assert.deepEqual(order("done", "ASC"), ["b", "c", "d", "a"]);
  assert.deepEqual(order("done", "DESC"), ["a", "b", "c", "d"]);
  // A property the base does not have is no sort at all.
  assert.deepEqual(order("nope", "DESC"), ["a", "b", "c", "d"]);
});

test("columns that name nothing are left out", () => {
  const order = [
    "file.name",
    "file.nope",
    "file.properties",
    "formula.no",
    "anything",
  ];
  assert.deepEqual(
    view({}, { order }).columns.map((column) => column.id),
    ["file.name", "note.anything"],
  );
});

test("filter groups", () => {
  const count = (global: unknown, own?: unknown) =>
    view(
      global === undefined ? {} : { filters: global },
      own === undefined ? {} : { filters: own },
    ).rows.length;
  assert.equal(count(""), 2);
  assert.equal(count({ and: [""] }), 0);
  assert.equal(count({ and: [] }), 2);
  assert.equal(count({ not: [] }), 2);
  assert.equal(count({ or: [] }), 0);
  assert.equal(count({ and: [{ or: [] }] }), 0);
  assert.equal(count({ or: [] }, "true"), 2);
  assert.equal(count("true", { not: ["price == 4"] }), 1);
  // A statement that does not parse is false, so `not` lets files through.
  assert.equal(count("1 +"), 0);
  assert.equal(count({ not: ["1 +"] }), 2);
  // One that fails leaves the file out whatever holds it.
  assert.equal(count({ not: ["nope()"] }), 0);
});

test("values sort by what they show", () => {
  const entries = snapshot({
    "a.md": '---\np: "[[X|Zed]]"\n---\n',
    "b.md": '---\np: "[[Y|Alpha]]"\n---\n',
    "c.md": "---\np: 2025-13-01\n---\n",
    "d.md": "---\np: Mid\n---\n",
  });
  const sort = [{ property: "p", direction: "ASC" }];
  assert.deepEqual(
    view({}, { sort }, entries).rows.map((row) => row.entry.basename),
    ["b", "d", "a", "c"],
  );
});

test("links with heading parts are compared and counted without their case", () => {
  check([
    ['link("Alien#H") == link("Alien#h")', "true"],
    ['link("Alien#H") == link("Alien#i")', "false"],
    ["file.links.unique().length", "4"],
    ['[link("Alien#h"), link("Alien#H")].unique().length', "1"],
  ]);
});

test("a file or a duration equals its text either way round", () => {
  check([
    ['"Books/Dune.md" == file', "true"],
    ['["Books/Dune.md"].contains(file)', "true"],
    ['"1d" == duration("1d")', "true"],
    ['["24h"].contains(duration("1d"))', "true"],
    ['86400000 == duration("1d")', "false"],
    ['"Dune" == file', "false"],
  ]);
});

test("an object as text holds each of its values as one text", () => {
  check(
    [
      [
        "note.toString()",
        '{"a":"1, 2","b":"","c":"{\\"d\\":\\"3\\"}","e":"null"}',
      ],
    ],
    {
      entry: {
        ...DUNE_ENTRY,
        frontmatter: { a: [1, [2]], b: [], c: { d: 3 }, e: null },
      },
    },
  );
});

test("an offset may be written without a colon", () => {
  const written = { ...DUNE_ENTRY, frontmatter: { at: "" } };
  for (const at of ["2025-01-01T10:00:00+0800", "2025-01-01T10:00:00+08:00"]) {
    written.frontmatter = { at };
    check(
      [
        ["number(at)", String(Date.UTC(2025, 0, 1, 2))],
        [`number(date("${at}"))`, String(Date.UTC(2025, 0, 1, 2))],
      ],
      { entry: written },
    );
  }
});
