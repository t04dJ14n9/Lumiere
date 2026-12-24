import test from "node:test";
import assert from "node:assert/strict";
import { parseSearch } from "../../../src/markdown/search/query";
import { searchVerdict } from "../../../src/workers/search-worker";
import type { SearchDocument } from "../../../src/markdown/search/evaluate";
import type { Mark, MatchRow } from "../../../src/plugins/search/protocol";

const PLAN = [
  "---",
  "status: Draft",
  "done:",
  "tags: [work, work/sub]",
  "aliases: [Big plan, Plan B]",
  "---",
  "# Plan",
  "- [ ] call Bob #work",
  "    - [ ] send the report",
  "    - [x] book a room",
  "- [x] buy milk",
  "- [-] drop the old report",
  "",
  "## Later",
  "The report is late; reports pile up.",
  "second line about Bob",
].join("\n");

function find(query: string, text = PLAN, path = "folder/Plan.md") {
  const { matched, details } = searchVerdict(parseSearch(query), {
    path,
    text,
  });
  return { matched, ...details };
}

/** `text` with its marked stretches between ⟦ and ⟧. */
function marked(text: string, marks: readonly Mark[] = []): string {
  let out = "";
  let at = 0;
  for (const { from, to } of marks) {
    out += `${text.slice(at, from)}⟦${text.slice(from, to)}⟧`;
    at = to;
  }
  return out + text.slice(at);
}
const shown = (row: MatchRow) =>
  (row.property === undefined ? "" : `${row.property}: `) +
  marked(row.text, row.marks);
const rows = (query: string, text?: string, path?: string) =>
  (find(query, text, path).rows ?? []).map(shown);
const count = (query: string, text?: string, path?: string) =>
  find(query, text, path).count;
const matched = (query: string, text?: string, path?: string) =>
  find(query, text, path).matched;

test("a word gives a row for each line that holds it, every occurrence marked and counted", () => {
  assert.deepEqual(rows("report"), [
    "    - [ ] send the ⟦report⟧",
    "- [-] drop the old ⟦report⟧",
    "The ⟦report⟧ is late; ⟦report⟧s pile up.",
  ]);
  assert.equal(count("report"), 4);
  assert.equal(find("report").rows?.[0]?.offset, PLAN.indexOf("report"));
});

test("frontmatter lines are ordinary rows", () => {
  assert.equal(rows("plan")[0], "aliases: [Big ⟦plan⟧, ⟦Plan⟧ B]");
});

test("several words and OR mark them all; an exclusion adds nothing", () => {
  assert.equal(
    rows("report bob").at(-1),
    "second line about ⟦Bob⟧",
    "each word on its own line",
  );
  assert.deepEqual(rows("milk OR room"), [
    "    - [x] book a ⟦room⟧",
    "- [x] buy ⟦milk⟧",
  ]);
  assert.deepEqual(rows("report -zzz"), rows("report"));
  assert.equal(matched("-zzz"), true);
  assert.deepEqual(rows("-zzz"), []);
  assert.equal(count("-zzz"), undefined);
});

test("a quoted phrase marks only whole words; a backslash takes the next character", () => {
  assert.deepEqual(rows('"report"'), [
    "    - [ ] send the ⟦report⟧",
    "- [-] drop the old ⟦report⟧",
    "The ⟦report⟧ is late; reports pile up.",
  ]);
  assert.deepEqual(rows(String.raw`"a\.b"`, "a.b"), ["⟦a.b⟧"]);
});

test("line, block and section give rows only where they are satisfied", () => {
  assert.deepEqual(rows("line:(report late)"), [
    "The ⟦report⟧ is ⟦late⟧; ⟦report⟧s pile up.",
  ]);
  assert.equal(matched("line:(report bob)"), false);
  assert.deepEqual(rows("section:(late bob)"), [
    "## ⟦Late⟧r",
    "The report is ⟦late⟧; reports pile up.",
    "second line about ⟦Bob⟧",
  ]);
  assert.equal(matched("block:(call send)"), false, "items are blocks");
  assert.deepEqual(rows("block:(late bob)"), [
    "The report is ⟦late⟧; reports pile up.",
    "second line about ⟦Bob⟧",
  ]);
  assert.equal(
    matched("block:(one two)", "> one\n>\n> two"),
    true,
    "a quote is one block",
  );
  assert.equal(
    matched("section:(one two)", "# A\none\n> ## B\ntwo"),
    true,
    "a quoted heading starts no section",
  );
  assert.equal(
    matched("section:plan", "no heading", "Plan.md"),
    true,
    "without headings a section is the note and its name",
  );
  assert.deepEqual(rows('line:""'), []);
});

test("task rows come from the items that match, each on its own", () => {
  assert.deepEqual(rows('task-todo:""'), [
    "- [ ] call Bob #work",
    "    - [ ] send the report",
  ]);
  assert.equal(count('task-todo:""'), 2);
  assert.equal(find('task-todo:""').rows?.[0]?.offset, PLAN.indexOf("- [ ]"));
  assert.deepEqual(rows("task-todo:call"), ["- [ ] ⟦call⟧ Bob #work"]);
  assert.deepEqual(rows("task-todo:report"), ["    - [ ] send the ⟦report⟧"]);
  assert.equal(matched("task-todo:(call report)"), false);
  assert.deepEqual(rows("task-done:x"), [
    "    - [⟦x⟧] book a room",
    "- [⟦x⟧] buy milk",
  ]);
  assert.deepEqual(rows("task-todo:-bob"), ["    - [ ] send the report"]);
  assert.equal(count("task-todo:-bob"), 1);
  assert.deepEqual(rows('task-todo:"" report').slice(0, 2), [
    "- [ ] call Bob #work",
    "    - [ ] send the ⟦report⟧",
  ]);
  assert.equal(count('task-todo:"" report'), 6);
});

test("a tag gives one property row for the frontmatter and one row per tagged line", () => {
  assert.deepEqual(rows("tag:work"), [
    "tags: work work/sub",
    "- [ ] call Bob ⟦#work⟧",
  ]);
  assert.equal(count("tag:#work"), 2);
  assert.equal(matched("tag:sub"), false);
});

test("a tag found in indexed metadata asks for the text its rows need", () => {
  const indexed: SearchDocument = {
    path: "Plan.md",
    text: "",
    metadata: { tags: ["work"], properties: {} },
  };
  assert.equal(searchVerdict(parseSearch("tag:work"), indexed).needsText, true);
});

test("property rows show name and value, with the matches in the value marked", () => {
  assert.deepEqual(rows("[aliases]"), ["aliases: Big plan Plan B"]);
  assert.equal(count("[aliases]"), 1);
  assert.deepEqual(rows("[aliases:plan]"), ["aliases: Big ⟦plan⟧ ⟦Plan⟧ B"]);
  assert.equal(count("[aliases:plan]"), 2);
  assert.equal(matched("[aliases:(big plan)]"), true);
  assert.equal(
    matched('[aliases:(big "Plan B")]'),
    false,
    "one item at a time",
  );
  assert.deepEqual(rows("[status] [done]"), ["done: null", "status: Draft"]);
  assert.deepEqual(rows("[stat]"), ["status: Draft"]);
  assert.equal(matched('["stat"]'), false);
  assert.deepEqual(rows("[status:]"), ["status: Draft"]);
  assert.equal(matched("[status:-x]"), false);
  assert.deepEqual(rows("[-a]"), ["done: null"]);
  assert.equal(count("[status:dra] [status:aft]"), 2);
});

test("special property values", () => {
  const note = [
    "---",
    "empty:",
    "none: []",
    "flag: true",
    "priority: 3",
    "due: 2024-05-01",
    'mixed: [a, 0, false, "", b]',
    "map: {a: 1}",
    "---",
  ].join("\n");
  assert.deepEqual(rows("[empty:null]", note), ["empty: ⟦null⟧"]);
  assert.deepEqual(rows("[empty:EMPTY]", note), ["empty: ⟦null⟧"]);
  assert.equal(matched("[none:EMPTY]", note), false);
  assert.deepEqual(rows("[flag:TRUE]", note), ["flag: ⟦true⟧"]);
  assert.equal(matched("[flag:FALSE]", note), false);
  assert.deepEqual(rows("[priority:>2]", note), ["priority: ⟦3⟧"]);
  assert.deepEqual(rows("[due:<2025]", note), ["due: ⟦2024-05-01⟧"]);
  assert.equal(matched('[priority:""]', note), false);
  assert.deepEqual(rows("[none]", note), ["none: "]);
  assert.deepEqual(rows("[mixed]", note), ["mixed: a b"]);
  assert.deepEqual(rows("[map]", note), ["map: [object Object]"]);
});

test("file and path mark the header only, at their places in the path", () => {
  assert.deepEqual(find("file:plan"), {
    matched: true,
    pathMarks: [{ from: 7, to: 11 }],
  });
  assert.deepEqual(find("path:folder"), {
    matched: true,
    count: 1,
    pathMarks: [{ from: 0, to: 6 }],
    wholePath: true,
  });
  assert.deepEqual(find("path:r/pl file:plan"), {
    matched: true,
    count: 1,
    pathMarks: [{ from: 5, to: 11 }],
    wholePath: true,
  });
  assert.deepEqual(find("md", "nothing").pathMarks, [{ from: 12, to: 14 }]);
  assert.equal(find("content:plan").pathMarks, undefined);
  assert.equal(find("line:plan").pathMarks, undefined);
});

test("a row keeps 100 characters to each side of its match", () => {
  const long = "x".repeat(150) + "KEY" + "y".repeat(150);
  assert.deepEqual(rows("KEY", long), [
    `...${"x".repeat(100)}⟦KEY⟧${"y".repeat(100)}...`,
  ]);
  const exact = "x".repeat(100) + "KEY" + "y".repeat(100);
  assert.deepEqual(rows("KEY", exact), [
    `...${"x".repeat(100)}⟦KEY⟧${"y".repeat(100)}...`,
  ]);
  const short = "x".repeat(99) + "KEY" + "y".repeat(99);
  assert.deepEqual(rows("KEY", short), [
    `${"x".repeat(99)}⟦KEY⟧${"y".repeat(99)}`,
  ]);
});

test("a match before a row's end joins it, lengthening it if need be", () => {
  const far = "KEY" + "-".repeat(250) + "KEY";
  assert.equal(rows("KEY", far).length, 2);
  const across = "KEY" + "-".repeat(98) + "KEY" + "-".repeat(200);
  assert.deepEqual(rows("KEY", across), [`⟦KEY⟧${"-".repeat(98)}⟦KEY⟧`]);
});

test("a cut never splits an emoji", () => {
  const text = "😀".repeat(60) + "aKEY";
  const [row] = find("KEY", text).rows!;
  assert.equal(row!.text, `...${"😀".repeat(49)}aKEY`);
});

test("a regular expression reads each line, spans lines, and counts no empty match", () => {
  assert.deepEqual(rows("/^second/"), ["⟦second⟧ line about Bob"]);
  assert.deepEqual(rows("/up\\.\\nsecond/"), [
    "The report is late; reports pile ⟦up.\nsecond⟧ line about Bob",
  ]);
});

test("a regular expression that only ever matches nothing matches no note", () => {
  for (const query of ["/q*/", "/^$/", "/(?=report)/"]) {
    assert.equal(matched(query), false, query);
    assert.equal(matched(`-${query}`), true, query);
  }
  // Empty matches before the first that is not do not matter.
  assert.deepEqual(rows("/b*/", "abc"), ["a⟦b⟧c"]);
});

test("accents and letters with plain spellings are found and marked as written", () => {
  assert.deepEqual(rows("lodz", "w Łódź."), ["w ⟦Łódź⟧."]);
  assert.deepEqual(rows("strasse", "Die Straße"), ["Die ⟦Straße⟧"]);
  assert.deepEqual(rows("aeo", "Ærø ǽø"), ["Ærø ⟦ǽø⟧"]);
  assert.deepEqual(rows("resume", "Un re\u0301sume\u0301 ici"), [
    "Un ⟦re\u0301sume\u0301⟧ ici",
  ]);
  assert.deepEqual(rows("天气", "今天天气很好"), ["今天⟦天气⟧很好"]);
});

test("rows of a CRLF note hold no carriage return and keep the file's offsets", () => {
  const text = "---\r\ns: a\r\n---\r\n# H\r\n- [ ] one\r\n\r\ntwo one\r\n";
  const result = find("one [s]", text);
  assert.deepEqual(result.rows?.map(shown), [
    "s: a",
    "- [ ] ⟦one⟧",
    "two ⟦one⟧",
  ]);
  assert.equal(result.rows?.[2]?.offset, text.lastIndexOf("one"));
  assert.equal(find('task:""', text).rows?.[0]?.offset, text.indexOf("- [ ]"));
});

test("a canvas is searched card by card, its rows ordered as its cards lie", () => {
  const card = (id: string, x: number, y: number, text: string) => ({
    id,
    type: "text",
    x,
    y,
    width: 1,
    height: 1,
    text,
  });
  const text = JSON.stringify({
    nodes: [
      card("a", 0, 100, "low report"),
      card("b", 100, 0, "right report"),
      card("c", 0, 0, "left report bob"),
    ],
    edges: [],
  });
  const canvas = (query: string) => find(query, text, "Board.canvas");
  assert.deepEqual(canvas("report").rows?.map(shown), [
    "left ⟦report⟧ bob",
    "right ⟦report⟧",
    "low ⟦report⟧",
  ]);
  assert.equal(canvas("report").count, undefined);
  assert.equal(canvas("report").rows?.[0]?.offset, undefined);
  assert.equal(canvas("low bob").matched, false);
  assert.equal(canvas("report board").matched, true);
  assert.equal(canvas("report -bob").matched, false);
});

test("a base is found by its name, and exclusions list every file", () => {
  assert.equal(matched("tasks", "", "Tasks.base"), true);
  assert.equal(matched("-zzz", "", "image.png"), true);
  assert.equal(matched("zzz", "", "image.png"), false);
});

test("one note's rows stop at a safety limit, and the rest are counted", () => {
  const result = find("hit", "hit\n".repeat(1200));
  assert.equal(result.rows?.length, 1000);
  assert.equal(result.hiddenRows, 200);
  assert.equal(result.count, 1200);
});

test("text after a list item's sub-list is still a block", () => {
  for (const text of [
    "1. step\n   - sub\n\n   ```\n   zebra\n   ```\n",
    "- parent\n    - child\n\n  after zebra\n",
    "- parent\n    - child\n\n  between\n\n    - other\n\n  after zebra\n",
  ]) {
    assert.equal(matched("block:zebra", text), true, text);
  }
  assert.equal(
    matched("block:(parent zebra)", "- parent\n    - child\n\n  zebra"),
    false,
    "it is apart from the item's own line",
  );
});

test("a long single line gets its rows well inside the worker's deadline", () => {
  const text = `# Screenshot\ndata:image/png;base64,${"iVBORw0KGgoAAAAN".repeat(130_000)}`;
  const start = performance.now();
  const result = find("Screenshot OR a", text);
  // The deadline is 5 s; finding each row's line anew took twice that.
  assert.ok(performance.now() - start < 5000);
  assert.equal(result.rows?.length, 1000);
  assert.ok((result.hiddenRows ?? 0) > 1000, "the rest are counted");
});

const canvasOf = (cards: string[]) =>
  JSON.stringify({
    nodes: cards.map((text, y) => ({
      id: String(y),
      type: "text",
      x: 0,
      y,
      width: 1,
      height: 1,
      text,
    })),
    edges: [],
  });

test("an exclusion on a large canvas reads its cards once, not once per card", () => {
  const text = canvasOf(Array.from({ length: 3000 }, (_, n) => `report ${n}`));
  const start = performance.now();
  assert.equal(matched("report -zzz", text, "Board.canvas"), true);
  assert.ok(performance.now() - start < 5000);
});

test("content: excludes a canvas by any of its cards, as the bare query does", () => {
  const text = canvasOf(["report", "bob"]);
  for (const query of [
    "report -bob",
    "content:(report -bob)",
    "match-case:content:(report -bob)",
  ]) {
    assert.equal(matched(query, text, "Board.canvas"), false, query);
  }
  assert.equal(matched("content:(report -zzz)", text, "Board.canvas"), true);
  assert.equal(
    matched("line:(report -bob)", text, "Board.canvas"),
    true,
    "within a line, only that line counts",
  );
});

test("an exclusion works beside a word in a property's value, and finds nothing alone", () => {
  const note = "---\ntags: [work]\nstatus: Draft\n---\n";
  assert.deepEqual(rows("[tags:work -done]", note), ["tags: ⟦work⟧"]);
  assert.deepEqual(rows("[status:Draft -old]", note), ["status: ⟦Draft⟧"]);
  assert.equal(matched("[status:Draft -dra]", note), false);
  assert.deepEqual(rows("[tags:work OR -b]", note), ["tags: ⟦work⟧"]);
  assert.deepEqual(rows("[tags:nope OR -b]", note), ["tags: work"]);
  for (const query of [
    "[tags:-b]",
    "[tags:(-a -b)]",
    "[tags:-a OR -b]",
    "tags:-b",
  ]) {
    assert.equal(matched(query, note), false, query);
  }
});

test("a task's text is all of its list item but the sub-lists", () => {
  const loose = "- [ ] call\n\n  then bob";
  assert.deepEqual(rows("task-todo:bob", loose), ["  then ⟦bob⟧"]);
  assert.equal(matched("task-todo:(call bob)", loose), true);
  assert.deepEqual(rows('task-todo:""', loose), ["- [ ] call"]);
  assert.equal(
    matched("task:bob", "- [ ] call\n\n  ```\n  bob\n  ```\n"),
    true,
  );
  const nested = "> - [ ] call\n>\n>   - sub zebra\n>\n>   then bob";
  assert.deepEqual(rows("task:bob", nested), [">   then ⟦bob⟧"]);
  assert.equal(matched("task:zebra", nested), false);
  assert.equal(matched("task:sub", "- [ ] call\n  - sub"), false);
});

test("a plain letter finds dotless i, eth, h with stroke and thorn, in either case", () => {
  const note = "ıstanbul Guðrún þor Ħamrun ÐÞ";
  for (const [query, found] of [
    ["istanbul", "ıstanbul"],
    ["gudrun", "Guðrún"],
    ["thor", "þor"],
    ["hamrun", "Ħamrun"],
    ["dth", "ÐÞ"],
    ["match-case:DTH", "ÐÞ"],
  ]) {
    assert.deepEqual(
      rows(query!, note),
      [note.replace(found!, `⟦${found}⟧`)],
      query,
    );
  }
});

test("a section: inside a section: looks in the sections under the outer heading", () => {
  const note = [
    "# alpha",
    "## sub",
    "beta",
    "### deeper",
    "gamma",
    "# other",
    "delta",
  ].join("\n");
  assert.deepEqual(rows("section:(alpha section:beta)", note), [
    "# ⟦alpha⟧",
    "⟦beta⟧",
  ]);
  assert.equal(matched("section:(alpha section:gamma)", note), true);
  assert.equal(matched("section:(sub section:gamma)", note), true);
  assert.equal(
    matched("section:(alpha section:(sub section:gamma))", note),
    true,
  );
  for (const query of [
    "section:(alpha section:alpha)",
    "section:(alpha section:delta)",
    "section:(gamma section:gamma)",
  ]) {
    assert.equal(matched(query, note), false, query);
  }
  assert.equal(matched("section:(section:alpha)", "# alpha\ntext"), false);
  assert.equal(matched("section:(section:alpha)", "alpha\n## sub"), false);
  assert.equal(
    matched("section:(alpha -section:beta)", note),
    false,
    "an exclusion looks under the same heading",
  );
});

test("a list inside a list, as an unquoted [[link]] is, is written as its text", () => {
  const note = [
    "---",
    "related: [[Note]]",
    "more:",
    "  - [[Big note], [other]]",
    "  - last",
    "  - [{a: 1}]",
    "loop: &loop [*loop, end]",
    "---",
  ].join("\n");
  assert.deepEqual(rows("[related]", note), ["related: Note"]);
  assert.deepEqual(rows("[related:note]", note), ["related: ⟦Note⟧"]);
  assert.deepEqual(rows("[more:note]", note), [
    "more: Big ⟦note⟧ other last [object Object]",
  ]);
  assert.deepEqual(rows("[more:last]", note), [
    "more: Big note other ⟦last⟧ [object Object]",
  ]);
  assert.equal(matched('[more:(other "Big note")]', note), false);
  assert.deepEqual(rows("[loop:end]", note), ["loop: ⟦end⟧"]);
});

test("on a canvas only text cards and the file's name are searched", () => {
  const box = { x: 0, y: 0, width: 1, height: 1 };
  const text = JSON.stringify({
    nodes: [
      { id: "a", type: "text", text: "words", ...box },
      { id: "b", type: "file", file: "att/photo.png", ...box },
      { id: "c", type: "link", url: "https://example.com/site", ...box },
      { id: "d", type: "group", label: "cluster", ...box },
    ],
    edges: [{ id: "e", fromNode: "a", toNode: "b", label: "arrow" }],
  });
  for (const query of ["photo", "site", "cluster", "arrow"]) {
    assert.equal(matched(query, text, "Board.canvas"), false, query);
  }
  assert.equal(matched("words", text, "Board.canvas"), true);
  assert.equal(matched("board -photo", text, "Board.canvas"), true);
});

test("the frontmatter tags key is read in any case, and written as in the note", () => {
  const note = "---\nstatus: a\nTags: [work]\n---\n";
  assert.deepEqual(rows("tag:work [status]", note), [
    "status: a",
    "Tags: work",
  ]);
  assert.equal(matched("tag:work", "---\nTag: [work]\n---\n"), false);
});

test('"", line:"" and content:"" list every file, images too, by its header', () => {
  for (const query of [
    '""',
    'line:""',
    'content:""',
    'match-case:line:""',
    '"" OR zzz',
  ]) {
    assert.deepEqual(find(query, "", "img.png"), { matched: true }, query);
  }
  for (const query of ['block:""', 'section:""', 'task:""', '"" zzz', '" "']) {
    assert.equal(matched(query, "", "img.png"), false, query);
  }
});
