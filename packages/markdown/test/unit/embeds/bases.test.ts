import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateBaseView,
  parseBaseYaml,
  selectBaseView,
  type BaseNoteEntry,
} from "../../../src/markdown/bases";

const SAMPLE_ENTRIES: BaseNoteEntry[] = [
  {
    path: "Projects/Alpha.md",
    basename: "Alpha",
    extension: "md",
    mtime: Date.parse("2026-10-20T12:00:00Z"),
    ctime: Date.parse("2026-10-20T12:00:00Z"),
    size: 1200,
    frontmatter: {
      status: "done",
      priority: 1,
      price: 20,
      count: 4,
      completed: true,
      due: "2026-10-15",
      owner: "[[Alice|Alice Smith]]",
      categories: ["frontend", "ui"],
    },
    tags: ["#project/active", "#featured"],
    links: ["Roadmap", "Alice"],
    embeds: [],
    backlinks: ["Index.md"],
  },
  {
    path: "Projects/Beta.md",
    basename: "Beta",
    extension: "md",
    mtime: Date.parse("2026-10-21T12:00:00Z"),
    ctime: Date.parse("2026-10-21T12:00:00Z"),
    size: 800,
    frontmatter: {
      status: "in-progress",
      priority: 3,
      price: 50,
      count: 2,
      completed: false,
      due: "2026-10-25",
      owner: "[[Bob]]",
      categories: ["backend"],
    },
    tags: ["#project/backlog"],
    links: ["Bob"],
    embeds: [],
    backlinks: [],
  },
  {
    path: "Notes/Scratch.md",
    basename: "Scratch",
    extension: "md",
    mtime: Date.parse("2026-10-22T12:00:00Z"),
    ctime: Date.parse("2026-10-22T12:00:00Z"),
    size: 300,
    frontmatter: {
      status: "todo",
      priority: 2,
    },
    tags: ["#misc"],
    links: [],
    embeds: [],
    backlinks: [],
  },
];

test("Obsidian Bases YAML parser and evaluator evaluate views, filters, formulas, and summaries", () => {
  const yaml = `
filters:
  and:
    - file.hasTag("project")
    - file.inFolder("Projects")
formulas:
  unit_price: "(price / count).round(2)"
  label: 'if(completed, "Ready", "Pending")'
properties:
  status:
    displayName: Status
  formula.unit_price:
    displayName: Unit Price
views:
  - type: table
    name: All Projects
    order:
      - file.name
      - status
      - formula.unit_price
      - formula.label
    sort:
      - property: priority
        direction: DESC
    summaries:
      price: Sum
      priority: Average
  - type: cards
    name: Done Only
    filters: 'status == "done"'
    order:
      - file.name
      - status
`;
  const def = parseBaseYaml(yaml);
  assert.equal(def.views.length, 2);

  const defaultView = selectBaseView(def);
  assert.equal(defaultView?.name, "All Projects");

  const evaluated = evaluateBaseView(def, defaultView!, SAMPLE_ENTRIES);
  assert.deepEqual(
    evaluated.rows.map((r) => r.entry.basename),
    ["Beta", "Alpha"],
  );
  assert.deepEqual(
    evaluated.columns.map((c) => c.displayName),
    ["file name", "Status", "Unit Price", "label"],
  );
  assert.deepEqual(evaluated.rows[0]!.cells["formula.unit_price"], {
    kind: "number",
    value: 25,
  });
  assert.deepEqual(evaluated.rows[1]!.cells["formula.unit_price"], {
    kind: "number",
    value: 5,
  });
  assert.deepEqual(evaluated.rows[1]!.cells["formula.label"], {
    kind: "string",
    value: "Ready",
  });
  assert.equal(evaluated.summaries["note.price"], "70");
  assert.equal(evaluated.summaries["note.priority"], "2");

  const doneView = selectBaseView(def, "Done Only");
  assert.equal(doneView?.type, "cards");
  const doneEval = evaluateBaseView(def, doneView!, SAMPLE_ENTRIES);
  assert.deepEqual(
    doneEval.rows.map((r) => r.entry.basename),
    ["Alpha"],
  );
});

test("Obsidian Bases supports groupBy, limit, list methods, regex matches, and link/date filters", () => {
  const yaml = `
views:
  - type: list
    name: Filtered
    filters:
      or:
        - 'file.hasLink("Roadmap") && categories.contains("ui")'
        - '/^Bet/.matches(file.name)'
    groupBy:
      property: status
      direction: ASC
    limit: 5
    order:
      - file.name
      - owner
      - file.tags
`;
  const def = parseBaseYaml(yaml);
  const view = selectBaseView(def, "filtered");
  assert.equal(view?.name, "Filtered");
  const evaluated = evaluateBaseView(def, view!, SAMPLE_ENTRIES);
  assert.equal(evaluated.rows.length, 2);
  assert.equal(evaluated.groups.length, 2);
  assert.deepEqual(evaluated.groups[0]!.key, {
    kind: "string",
    value: "done",
  });
  assert.deepEqual(evaluated.groups[1]!.key, {
    kind: "string",
    value: "in-progress",
  });
});

/** The named formulas of one note, shown as a table's cells would be. */
function cellsOf(
  formulas: Record<string, string>,
  frontmatter: Record<string, unknown>,
  nowMs: number,
) {
  const def = parseBaseYaml(
    JSON.stringify({
      formulas,
      views: [
        {
          type: "table",
          name: "T",
          order: Object.keys(formulas).map((name) => `formula.${name}`),
        },
      ],
    }),
  );
  const entry = { ...SAMPLE_ENTRIES[2]!, frontmatter };
  const { rows } = evaluateBaseView(def, def.views[0]!, [entry], { nowMs });
  return Object.fromEntries(
    Object.entries(rows[0]!.cells).map(([id, cell]) => [
      id.replace("formula.", ""),
      "value" in cell ? cell.value : null,
    ]),
  );
}

function inTimeZone(zone: string, run: () => void): void {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    run();
  } finally {
    if (before === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = before;
    }
  }
}

test("Bases dates and times are the user's local ones", () => {
  inTimeZone("Asia/Shanghai", () => {
    const cells = cellsOf(
      {
        due: "due",
        hour: "due.hour",
        time: "due.time()",
        day: "due.date()",
        format: 'due.format("YYYY-MM-DD HH:mm Z")',
        again: "date(due)",
        today: "today()",
        isToday: "day == today()",
        now: "now()",
      },
      { due: "2026-03-02T09:00", day: "2026-03-02" },
      new Date(2026, 2, 2, 7, 30).getTime(),
    );
    assert.deepEqual(cells, {
      due: "2026-03-02T09:00:00",
      hour: 9,
      time: "09:00:00",
      day: "2026-03-02",
      format: "2026-03-02 09:00 +08:00",
      again: "2026-03-02T09:00:00",
      today: "2026-03-02",
      isToday: true,
      now: "2026-03-02T07:30:00",
    });
  });
});

test("Bases counts whole days between dates across a daylight saving change", () => {
  inTimeZone("America/New_York", () => {
    const cells = cellsOf(
      {
        start: "start",
        next: 'start + "1d"',
        week: 'start + duration("7d")',
        back: 'end - "1d"',
        between: "(end - start).days",
      },
      { start: "2026-11-01", end: "2026-11-02" },
      0,
    );
    assert.deepEqual(cells, {
      start: "2026-11-01",
      next: "2026-11-02",
      week: "2026-11-08",
      back: "2026-11-01",
      between: 1,
    });
  });
});

test("link.asFile() reads the linked note", () => {
  const def = parseBaseYaml(`
formulas:
  name: author.asFile().name
  role: author.asFile().properties.role
  bracket: 'author.asFile().properties["role"]'
  typed: link("jane#Bio").asFile().name
  own: file.properties.author
  missing: link("Nobody").asFile().name
filters: file.name == "Book"
views:
  - type: table
    name: T
    order: [formula.name, formula.role, formula.bracket, formula.typed, formula.own, formula.missing]
`);
  const note = (path: string, frontmatter: Record<string, unknown>) => ({
    ...SAMPLE_ENTRIES[2]!,
    path,
    basename: path.slice(path.lastIndexOf("/") + 1, -3),
    frontmatter,
  });
  const { rows } = evaluateBaseView(def, def.views[0]!, [
    note("Library/Book.md", { author: "[[Jane]]" }),
    note("People/Jane.md", { role: "editor" }),
  ]);
  const text = (value: string) => ({ kind: "string", value });
  assert.deepEqual(rows[0]!.cells, {
    "formula.name": text("Jane"),
    "formula.role": text("editor"),
    "formula.bracket": text("editor"),
    "formula.typed": text("Jane"),
    "formula.own": { kind: "link", target: "Jane", label: "Jane" },
    "formula.missing": { kind: "null" },
  });
});

test("Bases replace() and split() take regular expressions, and split() a count", () => {
  const cells = cellsOf(
    {
      first: 'title.replace(/:/, "-")',
      all: 'title.replace(/:/g, "-")',
      group: 'title.replace(/(a):(b)/, "$2:$1")',
      plain: 'title.replace(":", "-")',
      split: 'title.split(/[:;]/).join("|")',
      two: 'title.split(":", 2).join("|")',
    },
    { title: "a:b:c" },
    0,
  );
  assert.deepEqual(cells, {
    first: "a-b:c",
    all: "a-b-c",
    group: "b:a:c",
    plain: "a-b-c",
    split: "a|b|c",
    two: "a|b",
  });
});

test("Bases counts days from a duration's fields, not by dividing it", () => {
  inTimeZone("UTC", () => {
    const cells = cellsOf(
      {
        round: '(date("2026-03-05") - today()).days.round()',
        floor: 'duration("36h").hours.floor()',
        fixed: 'duration("36h").days.toFixed(2)',
      },
      {},
      Date.parse("2026-03-02T12:00:00Z"),
    );
    assert.deepEqual(cells, { round: 3, floor: 36, fixed: "1.50" });
  });
});

test("Bases durations stay durations when added, scaled and divided", () => {
  inTimeZone("UTC", () => {
    const cells = cellsOf(
      {
        times: 'today() + duration("1d") * 2',
        half: 'today() + duration("4d") / 2',
        middle: 'today() + (date("2026-03-08") - today()) / 2',
        sum: 'today() + (duration("1d") + duration("1w"))',
        less: 'duration("1w") - duration("1d")',
        byZero: 'duration("1d") / 0',
      },
      {},
      Date.parse("2026-03-02T12:00:00Z"),
    );
    assert.deepEqual(cells, {
      times: "2026-03-04",
      half: "2026-03-04",
      middle: "2026-03-05T00:00:00",
      sum: "2026-03-10",
      less: "6 days",
      byZero: null,
    });
  });
});

test("link.asFile() finds a .markdown note", () => {
  const def = parseBaseYaml(`
views:
  - type: table
    name: T
    order: [formula.own, formula.named]
formulas:
  own: file.asLink().asFile().name
  named: link("Long").asFile().name
`);
  const { rows } = evaluateBaseView(def, def.views[0]!, [
    {
      ...SAMPLE_ENTRIES[2]!,
      path: "Long.markdown",
      basename: "Long",
    },
  ]);
  const name = { kind: "string", value: "Long" };
  assert.deepEqual(rows[0]!.cells, {
    "formula.own": name,
    "formula.named": name,
  });
});

test("Bases subtracts dates across a day whose midnight is skipped", () => {
  inTimeZone("America/Santiago", () => {
    const cells = cellsOf(
      {
        days: '(date("2026-09-07") - date("2026-09-06")).days',
        shifted: '(date("2026-09-07") + "12h" - date("2026-09-07")).days',
      },
      {},
      Date.parse("2026-09-01T12:00:00Z"),
    );
    assert.deepEqual(cells, { days: 1, shifted: 0.5 });
  });
});
