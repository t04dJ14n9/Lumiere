import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import {
  evaluateBaseView,
  parseBaseYaml,
  type BaseNoteEntry,
} from "../../../src/markdown/bases";
import { fileScope } from "../../../src/markdown/bases/scope-analysis";
import type { FileScope } from "../../../src/markdown/bases/file-scope";
import { decodeFiles } from "../../../src/plugins/resources/base-file-columns";
import { canvasLinks } from "../../../src/plugins/resources/canvas-links";
import { NoteResources } from "../../../src/plugins/resources/note-resources";
import { BaseSnapshots } from "../../../src/plugins/resources/base-snapshot";
import { PageBaseSnapshot } from "../../../src/plugins/resources/page-base-snapshot";
import { protocol } from "../../../src/plugins/resources/protocol";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

const root = "file:///vault";

/** A vault of `files`: the text of each note, nothing for any other file. */
function vault(files: Record<string, string>, excluded: string[] = []) {
  const index = new MemoryVaultIndex({
    root,
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles(
    Object.keys(files).map((path, at) => ({
      uri: `${root}/${path}`,
      path,
      mtime: 2000 + at,
      ctime: 1000 + at,
      size: 10 + at,
      excluded: excluded.includes(path),
    })),
  );
  for (const [path, text] of Object.entries(files)) {
    if (/\.(?:md|markdown)$/i.test(path)) {
      index.setMetadata(path, metadata(text));
    }
  }
  return index;
}

/** The page's `resources.baseFiles`, answered by `host` as the RPC would. */
function filesFrom(snapshots: BaseSnapshots) {
  const page = new PageBaseSnapshot();
  return (scope: FileScope) => {
    const reply = protocol.requests.baseFiles.result.parse(
      snapshots.files(scope, page.have),
    );
    return { reply, entries: page.entriesAfter(decodeFiles(reply)) };
  };
}

/** Every row of a base over `files`, as the page gets them. */
function everyEntry(files: Record<string, string>, excluded?: string[]) {
  const snapshots = new BaseSnapshots(vault(files, excluded));
  return [
    ...snapshots.reply(undefined, undefined).entries!,
    ...filesFrom(snapshots)(true).entries,
  ];
}

/** The paths a base of one view lists, over every file it asks for. */
function listed(
  yaml: string,
  files: Record<string, string>,
  excluded?: string[],
) {
  const definition = parseBaseYaml(yaml);
  const snapshots = new BaseSnapshots(vault(files, excluded));
  const scope = fileScope(definition);
  const entries = [
    ...snapshots.reply(undefined, undefined).entries!,
    ...(scope === false ? [] : filesFrom(snapshots)(scope).entries),
  ];
  const view = evaluateBaseView(definition, definition.views[0]!, entries);
  return view.rows.map((row) => row.entry.path);
}

/** The entries of a vault's notes, as the page receives them. */
function notes(files: Record<string, string>, excluded?: string[]) {
  const reply = new BaseSnapshots(vault(files, excluded)).reply(
    undefined,
    undefined,
  );
  return reply.entries!;
}

/** The cells a table of `columns` shows for the row at `path`. */
function cells(entries: BaseNoteEntry[], path: string, columns: string[]) {
  const definition = parseBaseYaml(
    `views:\n  - type: table\n    name: T\n    order: [${columns.join(", ")}]\n`,
  );
  const view = evaluateBaseView(definition, definition.views[0]!, entries);
  const row = view.rows.find((candidate) => candidate.entry.path === path)!;
  return columns.map((column) => row.cells[column]);
}

test("file.ctime is when the file was created, apart from when it was modified", () => {
  const entries = notes({ "A.md": "" });
  assert.deepEqual(
    cells(entries, "A.md", ["file.ctime", "file.mtime"]).map(
      (cell) => cell?.kind === "date" && cell.ms,
    ),
    [1000, 2000],
  );
});

/** A link's cell as a base writes it: `target|shown`. */
function written(cell: unknown): string[] {
  const list = cell as { items: { target?: string; label?: string }[] };
  return list.items.map((item) => `${item.target}|${item.label}`);
}

const DUNE = [
  "---",
  'rel: "[[Alien]]"',
  'alias: "[[Alien|the alien]]"',
  "nested:",
  '  list: ["[[Books/Emma]]", "see [[Ignored]]", "[m](Emma.md#Part)"]',
  "Tags: [book, sci/fi, 'two words', '#Book']",
  "tag: ignored",
  "---",
  "#inline/sub #book",
  "[[Alien]] [[Alien#Ch 1]] [[Nowhere]] [[#Here]] [the film](Alien.md)",
  "[web](https://example.com) ![[cover.png|200]] ![](https://a.b/x.png)",
].join("\n");

test("file.tags lists body tags, then the tags property's, without repeats", () => {
  const tags = (path: string, text: string) => {
    const [cell] = cells(notes({ [path]: text }), path, ["file.tags"]);
    return (cell as { items: { value: string }[] }).items.map((i) => i.value);
  };
  assert.deepEqual(tags("Dune.md", DUNE), [
    "#inline/sub",
    "#book",
    "#sci/fi",
    "#Book",
  ]);
  // A text is one tag, and one with a space is none.
  assert.deepEqual(tags("B.md", "---\ntags: a,b\n---\n"), ["#a,b"]);
  assert.deepEqual(tags("C.md", "---\ntags: a, b\n---\n"), []);
});

test("file.links lists property links, body links, then embeds, each with what it shows", () => {
  const entries = notes({ "Dune.md": DUNE, "Alien.md": "", "cover.png": "" });
  const [links, embeds] = cells(entries, "Dune.md", [
    "file.links",
    "file.embeds",
  ]);
  assert.deepEqual(written(links), [
    "Alien|Alien",
    "Alien|the alien",
    "Books/Emma|Books/Emma",
    "Emma.md#Part|m",
    "Alien|Alien",
    "Alien#Ch 1|Alien > Ch 1",
    "Nowhere|Nowhere",
    "#Here|Here",
    "Alien.md|the film",
    "cover.png|cover.png",
  ]);
  assert.deepEqual(written(embeds), ["cover.png|cover.png"]);
});

test("file.backlinks has one link per linking file, itself included, named without .md", () => {
  const entries = notes(
    {
      "Books/Dune.md": "[[Dune]] [[Alien]] [[Alien]]",
      "Alien.md": "",
      "Draft.md": "[[Alien]]",
    },
    ["Draft.md"],
  );
  const [alien] = cells(entries, "Alien.md", ["file.backlinks"]);
  assert.deepEqual(written(alien), [
    "Books/Dune.md|Dune",
    // Left out of the rows, but still a file that links here.
    "Draft.md|Draft",
  ]);
  const [dune] = cells(entries, "Books/Dune.md", ["file.backlinks"]);
  assert.deepEqual(written(dune), ["Books/Dune.md|Dune"]);
});

const MIXED = {
  "Books/Dune.md": "![[cover.png]]",
  "img/cover.png": "",
  "img/Photo.PNG": "",
  "Books/scan.pdf": "",
  "Books/Board.canvas": "",
  "All.base": "",
  LICENSE: "",
  "Old/skip.png": "",
};

test("a base without filters lists every file but the excluded ones", () => {
  const table = "views:\n  - type: table\n    name: T\n";
  assert.deepEqual(listed(table, MIXED, ["Old/skip.png"]).sort(), [
    "All.base",
    "Books/Board.canvas",
    "Books/Dune.md",
    "Books/scan.pdf",
    "LICENSE",
    "img/Photo.PNG",
    "img/cover.png",
  ]);
});

test("a file that is not a note keeps its extension in its name and has no properties", () => {
  const entries = everyEntry(MIXED);
  const read = (path: string) =>
    cells(entries, path, [
      "file.name",
      "file.basename",
      "file.fullname",
      "file.ext",
      "file.folder",
      "file.size",
      "file.ctime",
      "note.price",
    ]).map((cell) =>
      cell?.kind === "date" ? cell.ms : cell && "value" in cell && cell.value,
    );
  assert.deepEqual(read("Books/Dune.md"), [
    "Dune",
    "Dune",
    "Dune.md",
    "md",
    "Books",
    10,
    1000,
    false,
  ]);
  assert.deepEqual(read("img/Photo.PNG"), [
    "Photo.PNG",
    "Photo",
    "Photo.PNG",
    "png",
    "img",
    12,
    1002,
    false,
  ]);
  assert.deepEqual(read("LICENSE").slice(0, 5), [
    "LICENSE",
    "LICENSE",
    "LICENSE",
    "",
    "/",
  ]);
  const [tags, links, embeds, backlinks] = cells(entries, "img/cover.png", [
    "file.tags",
    "file.links",
    "file.embeds",
    "file.backlinks",
  ]);
  for (const empty of [tags, links, embeds]) {
    assert.deepEqual(empty, { kind: "list", items: [] });
  }
  assert.deepEqual(written(backlinks), ["Books/Dune.md|Dune"]);
});

test("a base asks only for the other files its filters can select", () => {
  const view = (filters: string) =>
    fileScope(
      parseBaseYaml(
        `filters: ${filters}\nviews:\n  - type: table\n    name: T\n`,
      ),
    );
  for (const notesOnly of [
    `'file.hasTag("book")'`,
    `'file.ext == "md"'`,
    `'status == "done"'`,
    `'note["price"] > 1'`,
    `'status'`,
    `'status.contains("a")'`,
    `'note.status.lower() == "done"'`,
    `'author.contains(this)'`,
    `'file.tags.contains("a")'`,
    `'file.inFolder("Books") && file.hasProperty("price")'`,
  ]) {
    assert.equal(view(notesOnly), false, notesOnly);
  }
  assert.deepEqual(view(`'file.inFolder("Books")'`), { folder: "Books" });
  assert.deepEqual(view(`'"PNG" == file.ext'`), { ext: "png" });
  assert.deepEqual(view(`'file.ext == "png"'`), { ext: "png" });
  assert.deepEqual(view(`'file.ext == "pdf" && file.size > 1'`), {
    ext: "pdf",
  });
  assert.deepEqual(view(`'file.ext == "png" || file.ext == "jpg"'`), {
    any: [{ ext: "png" }, { ext: "jpg" }],
  });
  for (const anyFile of [
    `'status != "done"'`,
    `'!file.hasTag("book")'`,
    `'status.isEmpty()'`,
    `'file.size > 10'`,
    `'status == done'`,
  ]) {
    assert.equal(view(anyFile), true, anyFile);
  }
  // A formula that looks a file up needs every file to find it.
  assert.equal(
    fileScope(
      parseBaseYaml(
        `filters: 'file.hasTag("a")'\nformulas:\n  f: 'link("x.png").asFile()'\n`,
      ),
    ),
    true,
  );
});

test("a link a base writes asks for no more than the files of its extension", () => {
  const scope = (formula: string) =>
    fileScope(
      parseBaseYaml(
        `filters: 'file.ext == "md"'\nformulas:\n  f: '${formula}'\nviews:\n  - type: table\n    name: T\n`,
      ),
    );
  // Notes, addresses, and what notes link, which the page knows by its path.
  for (const formula of [
    "link(up)",
    "link(file.name)",
    'link(file.path, "open")',
    "link(this.file.path)",
    "list(up).map(link(value))",
    'link("https://x.com")',
    'link("Alien#Ch 1")',
    'link(file.name + ".md")',
  ]) {
    assert.equal(scope(formula), false, formula);
  }
  for (const formula of [
    'link("img/a.PNG")',
    'link("a.png#x")',
    'file.links.contains("[[a.png|A]]")',
    'link("img/" + file.name + ".png")',
  ]) {
    assert.deepEqual(scope(formula), { ext: "png" }, formula);
  }
  assert.deepEqual(scope('[link("a.png"), link("b.pdf")]'), {
    any: [{ ext: "png" }, { ext: "pdf" }],
  });
  for (const formula of [
    'file("a")',
    "link(up).asFile()",
    "link(up).linksTo(this)",
  ]) {
    assert.equal(scope(formula), true, formula);
  }
});

/** The vault of a base in `Home.md`, whose links name files other ways. */
const LINKED = {
  "Home.md": '---\ncover: "[[cover.png]]"\nrefs: ["[[paper.pdf]]"]\n---\n',
  "A.md": '---\nrefs: ["[[img/cover.png]]"]\n---\n![[img/cover.png]]',
  "B.md": "[[cover.png]] [[docs/paper.pdf]]",
  "Board.canvas": "",
  "img/cover.png": "",
  "docs/paper.pdf": "",
};

/** A base in `Home.md` with `formula`, over the files it asks for or all. */
function fromHome(filter: string, formula: string, asksAll: boolean) {
  const definition = parseBaseYaml(
    `filters: '${filter}'\nformulas:\n  f: '${formula}'\nviews:\n  - type: table\n    name: T\n    order: [formula.f]\n`,
  );
  const index = vault(LINKED);
  const card = { type: "file", file: "img/cover.png" };
  const snapshots = new BaseSnapshots(
    index,
    new Map([["Board.canvas", canvasLinks(JSON.stringify({ nodes: [card] }))]]),
  );
  const scope = asksAll || fileScope(definition);
  const entries = [
    ...snapshots.reply(undefined, undefined).entries!,
    ...(scope === false ? [] : filesFrom(snapshots)(scope).entries),
  ];
  return evaluateBaseView(definition, definition.views[0]!, entries, {
    thisEntry: entries.find((entry) => entry.path === "Home.md")!,
  }).rows.map((row) => ({ path: row.entry.path, f: row.cells["formula.f"] }));
}

test("links compare and draw by their files whether or not the base asked for those", () => {
  for (const filter of [
    'file.ext == "md" && file.embeds.contains(this.cover)',
    'file.ext == "md" && refs == this.cover',
    "file.links.contains(this.cover)",
    'file.ext == "md" && file.hasLink("cover.png")',
    'file.ext == "md" && file.hasLink(this.cover)',
  ]) {
    const rows = fromHome(filter, "this.file.links", false);
    assert.deepEqual(rows, fromHome(filter, "this.file.links", true), filter);
    assert.ok(rows.length > 0, filter);
    // Existing files, so none is drawn as missing.
    assert.doesNotMatch(JSON.stringify(rows), /unresolved/, filter);
  }
});

test("the rows of a base are the same whichever files it had to ask for", () => {
  const files = {
    "Books/Dune.md": "#book",
    "Books/cover.png": "",
    "img/map.png": "",
  };
  const table = "views:\n  - type: table\n    name: T\n";
  assert.deepEqual(listed(`filters: file.inFolder("Books")\n${table}`, files), [
    "Books/cover.png",
    "Books/Dune.md",
  ]);
  assert.deepEqual(listed(`filters: file.ext == "png"\n${table}`, files), [
    "Books/cover.png",
    "img/map.png",
  ]);
  assert.deepEqual(listed(`filters: file.hasTag("book")\n${table}`, files), [
    "Books/Dune.md",
  ]);
});

test("a method on an empty property is judged by what it gives, so no row is lost", () => {
  const files = { "A.md": "---\nx: a\n---\n", "b.png": "", "c.pdf": "" };
  const snapshots = new BaseSnapshots(vault(files));
  const all = [
    ...snapshots.reply(undefined, undefined).entries!,
    ...filesFrom(snapshots)(true).entries,
  ];
  const table = "views:\n  - type: table\n    name: T\n";
  for (const filter of [
    'x.lower() == ""',
    'x.trim() == ""',
    'x.upper() == ""',
    'x.title() == ""',
    'x.slice(0) == ""',
    'x.replace("a", "b") == ""',
    'x.contains("")',
    'x.startsWith("")',
    'x.endsWith("")',
    'x.matches("^$")',
    "x.containsAll()",
    'x.split(",").length == 1',
    "x.contains(y)",
    'x.lower() < "b"',
    '!x.contains("a")',
  ]) {
    const yaml = `filters: '${filter}'\n${table}`;
    const definition = parseBaseYaml(yaml);
    const rows = evaluateBaseView(definition, definition.views[0]!, all).rows;
    assert.deepEqual(
      listed(yaml, files),
      rows.map((row) => row.entry.path),
      filter,
    );
  }
});

test("a long chain of conditions is a scope the host accepts", () => {
  for (const [joint, term] of [
    ["||", (n: number) => `file.inFolder("e${n}")`],
    ["&&", (n: number) => `file.inFolder("e${n}")`],
  ] as const) {
    const filter = Array.from({ length: 60 }, (_, n) => term(n)).join(joint);
    const scope = fileScope(
      parseBaseYaml(
        `filters: '${filter}'\nviews:\n  - type: table\n    name: T\n`,
      ),
    );
    const sent = protocol.requests.baseFiles.params.parse({ scope });
    assert.deepEqual(sent.scope, scope);
  }
});

test("empty cells sort last in both directions, and as unchecked beside a checkbox", () => {
  const files = {
    "a.md": "---\ndate: 2025-01-01\ndone: true\n---\n",
    "b.md": "---\ndate: 2025-02-01\ndone: false\n---\n",
    "c.png": "",
  };
  const sorted = (property: string, direction: string) =>
    listed(
      `views:\n  - type: table\n    name: T\n    sort:\n      - property: ${property}\n        direction: ${direction}\n`,
      files,
    );
  assert.deepEqual(sorted("date", "ASC"), ["a.md", "b.md", "c.png"]);
  assert.deepEqual(sorted("date", "DESC"), ["b.md", "a.md", "c.png"]);
  assert.deepEqual(sorted("done", "ASC"), ["b.md", "c.png", "a.md"]);
  assert.deepEqual(sorted("done", "DESC"), ["a.md", "b.md", "c.png"]);
  const definition = parseBaseYaml(
    "views:\n  - type: table\n    name: T\n    groupBy:\n      property: date\n      direction: DESC\n",
  );
  const grouped = evaluateBaseView(
    definition,
    definition.views[0]!,
    everyEntry(files),
  );
  assert.deepEqual(
    grouped.groups.map((group) => group.rows.map((row) => row.entry.path)),
    [["b.md"], ["a.md"], ["c.png"]],
  );
});

/** The rows of `filter`, for a base in the note or file at `here`. */
function rowsFor(filter: string, here: string, files: Record<string, string>) {
  const definition = parseBaseYaml(
    `filters: '${filter}'\nviews:\n  - type: table\n    name: T\n`,
  );
  const entries = everyEntry(files);
  const view = evaluateBaseView(definition, definition.views[0]!, entries, {
    thisEntry: entries.find((entry) => entry.path === here)!,
  });
  return view.rows.map((row) => row.entry.path);
}

test("a list of links holds a file that one of them names with a heading", () => {
  const files = {
    "Films/Alien.md": "",
    "A.md": "[[Alien#Chapter 1]]",
    "B.md": "[[Other]]",
    "C.md": "[a](Films/Alien.md#h)",
    "D.md": "![[img/cover.png]] [[Films/Alien|the movie]]",
    "img/cover.png": "",
  };
  const rows = (filter: string, here = "Films/Alien.md") =>
    rowsFor(filter, here, files);
  for (const file of ["this.file", "this", 'file("Alien")']) {
    assert.deepEqual(
      rows(`file.links.contains(${file})`),
      ["A.md", "C.md", "D.md"],
      file,
    );
  }
  // A link keeps the heading apart, and a text the folder too; links that
  // find one file are equal (rule 55).
  assert.deepEqual(rows('file.links.contains(link("Alien"))'), ["D.md"]);
  assert.deepEqual(rows('file.links.contains("Alien")'), []);
  assert.deepEqual(rows("file.embeds.contains(this.file)", "img/cover.png"), [
    "D.md",
  ]);
  assert.deepEqual(rows("file.backlinks.contains(this.file)", "A.md"), [
    "Films/Alien.md",
  ]);
  assert.deepEqual(rows("file.backlinks.contains(this.file)", "D.md"), [
    "Films/Alien.md",
    "img/cover.png",
  ]);
});

test("an alias changes what a link shows, not what it is", () => {
  const entries = notes({
    "A.md": "[[2025-01-01|here]] [[2025-01-02|here]] [[2025-01-01]]",
  });
  const definition = parseBaseYaml(
    "formulas:\n  unique: 'file.links.unique().length'\n  found: 'file.links[0].startsWith(\"2025\")'\nviews:\n  - type: table\n    name: T\n    order: [formula.unique, formula.found]\n",
  );
  const view = evaluateBaseView(definition, definition.views[0]!, entries);
  assert.deepEqual(view.rows[0]!.cells, {
    "formula.unique": { kind: "number", value: 2 },
    "formula.found": { kind: "boolean", value: true },
  });
});

test("the host sends other files once, then only those that changed", () => {
  const index = vault({ "A.md": "", "a.png": "", "b.png": "", "c.pdf": "" });
  const snapshots = new BaseSnapshots(index);
  index.onDidChange(() => snapshots.invalidate());
  const load = filesFrom(snapshots);
  const first = load({ ext: "png" });
  assert.deepEqual(first.reply.files?.paths, ["a.png", "b.png"]);
  const again = load({ ext: "png" });
  assert.equal(again.reply.files, undefined);
  assert.equal(again.reply.changed, undefined);
  assert.deepEqual(again.entries, first.entries);

  index.upsertFile({ uri: `${root}/b.png`, path: "b.png", mtime: 9, size: 9 });
  const changed = load({ ext: "png" });
  assert.deepEqual(changed.reply.changed?.paths, ["b.png"]);
  assert.deepEqual(
    changed.entries.map((entry) => [entry.path, entry.size]),
    [
      ["a.png", 11],
      ["b.png", 9],
    ],
  );
  // A base that selects more gets the wider list, whole.
  assert.deepEqual(load({ ext: "pdf" }).reply.files?.paths, [
    "a.png",
    "b.png",
    "c.pdf",
  ]);
});

test("a link in a formula finds a file that is not a note by its name", () => {
  const entries = everyEntry({ "A.md": "", "img/cover.png": "" });
  const definition = parseBaseYaml(
    `formulas:\n  size: 'link("cover.png").asFile().size'\nviews:\n  - type: table\n    name: T\n    order: [formula.size]\n`,
  );
  const view = evaluateBaseView(definition, definition.views[0]!, entries);
  assert.deepEqual(view.rows[0]!.cells["formula.size"], {
    kind: "number",
    value: 11,
  });
});

test("an empty or group matches no file when it is the only filters, and nothing else filters", () => {
  const files = { "A.md": "", "B.md": "" };
  const rows = (global: string, view: string) =>
    listed(
      `${global && `filters: ${global}\n`}views:\n  - type: table\n    name: T\n${view && `    filters: ${view}\n`}`,
      files,
    ).length;
  assert.equal(rows("{or: []}", ""), 0);
  assert.equal(rows("", "{or: []}"), 0);
  assert.equal(rows("{and: [{or: []}]}", ""), 0);
  // With a global and a view filter, empty groups are ignored.
  assert.equal(rows("{or: []}", "{and: []}"), 2);
  assert.equal(rows('{and: [{or: []}, "true"]}', '"true"'), 2);
  assert.equal(rows("{and: []}", ""), 2);
  assert.equal(rows("{not: []}", ""), 2);
  // An empty text is false inside a group, and no filter by itself.
  assert.equal(rows('{and: [""]}', ""), 0);
  assert.equal(rows('""', ""), 2);
});

/** The headers of a view's columns. */
function headers(yaml: string) {
  const definition = parseBaseYaml(yaml);
  const view = evaluateBaseView(definition, definition.views[0]!, []);
  return view.columns.map((column) => column.displayName);
}

test("columns are headed as Obsidian heads them, and file name alone by default", () => {
  assert.deepEqual(
    headers(
      "properties:\n  price:\n    displayName: Cost\nviews:\n  - type: table\n    name: T\n",
    ),
    ["file name"],
  );
  const order = [
    "file",
    "file.name",
    "file.basename",
    "file.fullname",
    "file.path",
    "file.folder",
    "file.ext",
    "file.ctime",
    "file.mtime",
    "file.size",
    "file.links",
    "file.backlinks",
    "file.embeds",
    "file.tags",
    "price",
    "formula.f",
    // Not columns: an object, and names that are nothing.
    "file.properties",
    "file.foo",
    "formula.gone",
  ];
  assert.deepEqual(
    headers(
      `formulas:\n  f: '1'\nviews:\n  - type: table\n    name: T\n    order: [${order.join(", ")}]\n`,
    ),
    [
      "file",
      "file name",
      "file base name",
      "file full name",
      "file path",
      "folder",
      "file extension",
      "created time",
      "modified time",
      "file size",
      "file links",
      "file backlinks",
      "file embeds",
      "file tags",
      "price",
      "f",
    ],
  );
});

test("rows that sort alike are in the order of their paths", () => {
  const files = { "b/x.png": "", "a/y.md": "", "a/x.png": "" };
  assert.deepEqual(
    listed(
      "views:\n  - type: table\n    name: T\n    sort:\n      - property: file.tags\n        direction: ASC\n",
      files,
    ),
    ["a/x.png", "a/y.md", "b/x.png"],
  );
});

test("a group with no value is last in both directions, a checkbox's too", () => {
  const files = {
    "a.md": "---\ndone: true\n---\n",
    "b.md": "---\ndone: false\n---\n",
    "c.md": "",
  };
  const grouped = (direction: string) => {
    const definition = parseBaseYaml(
      `views:\n  - type: table\n    name: T\n    groupBy:\n      property: done\n      direction: ${direction}\n`,
    );
    const view = evaluateBaseView(
      definition,
      definition.views[0]!,
      everyEntry(files),
    );
    return view.groups.map((group) => group.rows.map((row) => row.entry.path));
  };
  assert.deepEqual(grouped("ASC"), [["b.md"], ["a.md"], ["c.md"]]);
  assert.deepEqual(grouped("DESC"), [["a.md"], ["b.md"], ["c.md"]]);
});

test("rows that tie are in the natural order of their paths, without case or accents", () => {
  const files = {
    "Zebra.md": "",
    "item10.md": "",
    "item2.md": "",
    "apple.md": "",
    "a10/same.md": "",
    "a2/same.md": "",
  };
  const table = "views:\n  - type: table\n    name: T\n";
  assert.deepEqual(
    listed(
      `${table}    sort:\n      - property: file.size\n        direction: ASC\n`,
      { "b.png": "", "a.png": "" },
    ),
    ["b.png", "a.png"],
  );
  assert.deepEqual(
    listed(
      `${table}    sort:\n      - property: file.tags\n        direction: DESC\n`,
      files,
    ),
    [
      "a2/same.md",
      "a10/same.md",
      "apple.md",
      "item2.md",
      "item10.md",
      "Zebra.md",
    ],
  );
});

test("a sort by a property the base does not have is ignored", () => {
  const files = { "z/a.md": "", "a/z.md": "---\nrank: 1\n---\n" };
  const sorted = (property: string, extra = "") =>
    listed(
      `${extra}views:\n  - type: table\n    name: T\n    sort:\n      - property: ${property}\n        direction: DESC\n`,
      files,
    );
  // By file name, as with no sort at all.
  for (const property of ["gone", "formula.gone", "file.gone"]) {
    assert.deepEqual(sorted(property), ["z/a.md", "a/z.md"], property);
  }
  // A property the base defines, or some row has, is sorted by.
  assert.deepEqual(
    sorted("gone", "properties:\n  gone:\n    displayName: G\n"),
    ["a/z.md", "z/a.md"],
  );
  assert.deepEqual(sorted("Rank"), ["a/z.md", "z/a.md"]);
});

test("an excluded file is no row, but is still `this` and found by links", () => {
  const files = {
    "A.md": '---\nauthor: "[[Ann]]"\n---\n',
    "Private/Ann.md": "---\nborn: 1\n---\n",
    "Private/Home.md": "---\nborn: 2\n---\n",
  };
  const snapshots = new BaseSnapshots(
    vault(files, ["Private/Ann.md", "Private/Home.md"]),
  );
  const { entries, thisEntry } = snapshots.reply("Private/Home.md", undefined);
  const definition = parseBaseYaml(
    "formulas:\n  born: 'author.asFile().properties.born'\n  here: 'this.born'\nviews:\n  - type: table\n    name: T\n    order: [formula.born, formula.here]\n",
  );
  const view = evaluateBaseView(definition, definition.views[0]!, entries!, {
    thisEntry: thisEntry!,
  });
  assert.deepEqual(
    view.rows.map((row) => [row.entry.path, row.cells]),
    [
      [
        "A.md",
        {
          "formula.born": { kind: "number", value: 1 },
          "formula.here": { kind: "number", value: 2 },
        },
      ],
    ],
  );
  assert.equal(view.totalMatches, 1);
});

test("an excluded file that is not a note is found by a link, and is no row", () => {
  const files = { "A.md": "", "Old/cover.png": "" };
  const table = "views:\n  - type: table\n    name: T\n";
  const yaml = `formulas:\n  size: 'link("cover.png").asFile().size'\n${table}    order: [formula.size]\n`;
  const definition = parseBaseYaml(yaml);
  const snapshots = new BaseSnapshots(vault(files, ["Old/cover.png"]));
  const view = evaluateBaseView(definition, definition.views[0]!, [
    ...snapshots.reply(undefined, undefined).entries!,
    ...filesFrom(snapshots)(true).entries,
  ]);
  assert.deepEqual(
    view.rows.map((row) => [row.entry.path, row.cells["formula.size"]]),
    [["A.md", { kind: "number", value: 11 }]],
  );
});

test("a cover's text is a link from its row's note, to a picture of the vault", async () => {
  const index = vault({
    "Home.md": "",
    "Books/Dune/Dune.md": "",
    "Books/Dune/dune.jpg": "",
    "Books/Emma/Emma.md": "",
    "Books/Emma/dune.jpg": "",
    "img/C# 1.png": "",
  });
  const resources = new NoteResources({
    source: `${root}/Home.md`,
    vault: index,
    host: {
      workspace: {
        stat: async () => ({ mtime: 7, symbolicLink: false }),
        realContains: async () => true,
      },
    } as never,
    resourceUrl: (uri) => uri,
  });
  const url = async (target: string, note = "Books/Emma/Emma.md") =>
    (await resources.picture(target, note)).url;
  assert.equal(
    await url("dune.jpg", "Books/Dune/Dune.md"),
    `${root}/Books/Dune/dune.jpg?v=7`,
  );
  assert.equal(await url("./dune.jpg"), `${root}/Books/Emma/dune.jpg?v=7`);
  assert.equal(
    await url("../Dune/dune.jpg"),
    `${root}/Books/Dune/dune.jpg?v=7`,
  );
  // A vault path holds its `#` as part of the name.
  assert.equal(await url("img/C# 1.png"), `${root}/img/C# 1.png?v=7`);
  await assert.rejects(url("Home"), /not found/);
  await assert.rejects(url("gone.png"), /not found/);
});

const BOARD = JSON.stringify({
  nodes: [
    { id: "1", type: "file", file: "img/map.png" },
    { id: "2", type: "text", text: "![[cover.png]] [[Alien|the film]] #tag" },
    { id: "3", type: "file", file: "Notes/Dune.md", subpath: "#Part" },
    { id: "4", type: "group", background: "img/back.png" },
    { id: "5", type: "link", url: "https://example.com" },
    { id: "6", type: "text", text: "[[Nowhere]]" },
  ],
  edges: [],
});

test("a canvas links its text cards' links, then the files of its cards and backgrounds", () => {
  assert.deepEqual(canvasLinks(BOARD), {
    links: [
      "Alien",
      "cover.png",
      "Nowhere",
      "img/map.png",
      "Notes/Dune.md#Part",
      "img/back.png",
    ],
    linkLabels: { "0": "the film" },
    embeds: [],
  });
  for (const broken of ["", "[]", '{"nodes": 1}', '{"nodes": [null, {}]}']) {
    assert.deepEqual(canvasLinks(broken), { links: [], embeds: [] }, broken);
  }
});

test("a canvas has file.links, and is a backlink of what it links or holds", async () => {
  const files = {
    "Board.canvas": "",
    "Alien.md": "",
    "Notes/Dune.md": "",
    "img/map.png": "",
  };
  const index = vault(files);
  const resources = new NoteResources({
    source: `${root}/Alien.md`,
    vault: index,
    host: {
      workspace: { read: async () => new TextEncoder().encode(BOARD) },
    } as never,
    resourceUrl: (uri) => uri,
  });
  await resources.readCanvases();
  const page = new PageBaseSnapshot();
  const entries = [
    ...resources.baseSnapshot(`${root}/Alien.md`).entries!,
    ...page.entriesAfter(
      decodeFiles(
        protocol.requests.baseFiles.result.parse(
          resources.baseFileList({ ext: "canvas" }),
        ),
      ),
    ),
  ];
  const definition = parseBaseYaml(
    'filters: file.hasLink("Alien")\nviews:\n  - type: table\n    name: T\n    order: [file.links, file.embeds]\n',
  );
  const view = evaluateBaseView(definition, definition.views[0]!, entries);
  assert.deepEqual(
    view.rows.map((row) => row.entry.path),
    ["Board.canvas"],
  );
  const { "file.links": links, "file.embeds": embeds } = view.rows[0]!.cells;
  assert.equal((links as { items: unknown[] }).items.length, 6);
  assert.deepEqual(embeds, { kind: "list", items: [] });
  for (const path of ["Alien.md", "Notes/Dune.md"]) {
    const [backlinks] = cells(entries, path, ["file.backlinks"]);
    assert.deepEqual(written(backlinks), ["Board.canvas|Board.canvas"], path);
  }
  const scope = (filter: string) =>
    fileScope(
      parseBaseYaml(
        `filters: '${filter}'\nviews:\n  - type: table\n    name: T\n`,
      ),
    );
  assert.deepEqual(scope("file.hasLink(this)"), { ext: "canvas" });
  assert.deepEqual(scope("file.links.contains(this)"), { ext: "canvas" });
});

test("looking a file up by name asks for every file; drawing a picture does not", () => {
  const scope = (formula: string) =>
    fileScope(
      parseBaseYaml(
        `filters: file.ext == "md"\nformulas:\n  f: '${formula}'\n`,
      ),
    );
  assert.equal(scope('image("img/cover.png")'), false);
  assert.equal(scope('link("Alien")'), false);
  assert.equal(scope('file("cover.png").size'), true);
  assert.equal(scope('link("cover.png").asFile()'), true);
});

test("file() finds any file, which a cell shows under its name", () => {
  const definition = parseBaseYaml(
    [
      'filters: file.name == "a"',
      "formulas:",
      '  found: file("cover.png")',
      "views:",
      "  - type: table",
      "    name: T",
      "    order: [formula.found]",
    ].join("\n"),
  );
  const entries = everyEntry({ "a.md": "", "img/cover.png": "" });
  const { rows } = evaluateBaseView(definition, definition.views[0]!, entries);
  const cell = rows[0]!.cells["formula.found"];
  assert.deepEqual(cell, {
    kind: "link",
    target: "img/cover.png",
    label: "cover.png",
  });
});
