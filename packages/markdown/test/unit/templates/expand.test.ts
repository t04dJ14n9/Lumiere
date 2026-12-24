import assert from "node:assert/strict";
import test from "node:test";
import {
  currentDateTime,
  expandTemplateWithReport,
  formatLocalDate,
} from "../../../src/markdown/templates";
import {
  formatMoment,
  unsupportedMomentTokens,
  utcFields,
} from "../../../src/markdown/moment-format";
import {
  templateFiles,
  templateFolder,
  templatePickItems,
} from "../../../src/plugins/templates/list";
import type { VaultFile } from "../../../src/plugins/vault/api";
import { frontmatter } from "../../../src/markdown/properties";

const expandTemplate = (...args: Parameters<typeof expandTemplateWithReport>) =>
  expandTemplateWithReport(...args).text;

// Local wall-clock time: 2026-11-05 09:07:03, whatever the test machine's zone.
const NOW = new Date(2026, 10, 5, 9, 7, 3);

test("expands title, date and time with the default formats", () => {
  assert.equal(
    expandTemplate("# {{title}}\n{{date}} {{time}}", {
      title: "Plan",
      now: NOW,
    }),
    "# Plan\n2026-11-05 09:07",
  );
});

test("configured formats apply to bare tokens; inline formats win", () => {
  const context = {
    title: "Plan",
    now: NOW,
    dateFormat: "DD/MM/YYYY",
    timeFormat: "HH.mm.ss",
  };
  assert.equal(
    expandTemplate("{{date}} {{time}} {{date:YYYYMMDD}} {{time:HH}}", context),
    "05/11/2026 09.07.03 20261105 09",
  );
});

// Obsidian 1.15.0 matches variable names without case (read in its code).
test("variable names match in any case, as in Obsidian", () => {
  assert.equal(
    expandTemplate("{{Title}} {{TITLE}} {{Date}} {{TIME}} {{DATE:YYYY}}", {
      title: "Plan",
      now: NOW,
    }),
    "Plan Plan 2026-11-05 09:07 2026",
  );
});

test("Insert Current Date and Time write the configured formats, else Obsidian's defaults", () => {
  assert.equal(currentDateTime("date", { now: NOW }).text, "2026-11-05");
  assert.equal(currentDateTime("time", { now: NOW }).text, "09:07");
  assert.equal(
    currentDateTime("date", { now: NOW, dateFormat: "DD/MM/YYYY" }).text,
    "05/11/2026",
  );
  assert.equal(
    currentDateTime("time", { now: NOW, timeFormat: "", dateFormat: "Y" }).text,
    "09:07",
  );
});

test("empty configured formats fall back to the defaults", () => {
  assert.equal(
    expandTemplate("{{date}} {{time}}", {
      title: "",
      now: NOW,
      dateFormat: "",
      timeFormat: "",
    }),
    "2026-11-05 09:07",
  );
});

test("unknown tokens, a formatted title and broken braces stay as written", () => {
  const text = "{{author}} {{title:X}} {{date {date}} {{ date }}";
  assert.equal(expandTemplate(text, { title: "T", now: NOW }), text);
});

test("formatLocalDate writes local time, not UTC", () => {
  assert.equal(
    formatLocalDate(NOW, "YYYY-MM-DD HH:mm:ss"),
    "2026-11-05 09:07:03",
  );
});

test("Moment's common tokens are written as Moment writes them", () => {
  const cases: [string, string][] = [
    ["dddd, MMMM Do YYYY", "Thursday, November 5th 2026"],
    ["ddd MMM D, YY", "Thu Nov 5, 26"],
    ["h:mm A", "9:07 AM"],
    ["hh:mm a", "09:07 am"],
    ["YYYY-MM-DDTHH:mm", "2026-11-05T09:07"],
    ["[Week] W, GGGG", "Week 45, 2026"],
    ["DDDD DDD Q E d dd", "309 309 4 4 4 Th"],
    ["YYYY年MM月DD日", "2026年11月05日"],
    ["LL", "November 5, 2026"],
    ["[MMMM] MMMM", "MMMM November"],
  ];
  for (const [format, expected] of cases) {
    assert.equal(formatLocalDate(NOW, format), expected, format);
    assert.deepEqual(unsupportedMomentTokens(format), [], format);
  }
  assert.equal(formatLocalDate(new Date(2027, 0, 1), "GGGG-[W]WW"), "2026-W53");
  assert.deepEqual(
    [1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map((day) =>
      formatLocalDate(new Date(2026, 0, day), "Do"),
    ),
    [
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
    ],
  );
});

test("tokens VSCodian cannot write are reported and written as they are", () => {
  for (const format of ["gggg-[W]ww", "YYYYYY", "N", "zz"]) {
    assert.notDeepEqual(unsupportedMomentTokens(format), [], format);
  }
  const { text, unsupported } = expandTemplateWithReport(
    "{{date:gggg [w]w}} {{time}}",
    { title: "T", now: NOW },
  );
  assert.equal(text, "gggg ww 09:07");
  assert.deepEqual(unsupported, ["gggg", "w"]);
  assert.deepEqual(
    expandTemplateWithReport("{{date:dddd}}", { title: "T", now: NOW })
      .unsupported,
    [],
  );
});

function file(path: string): VaultFile {
  const name = path.split("/").pop()!;
  const dot = name.lastIndexOf(".");
  return {
    path,
    basename: name.slice(0, dot),
    extension: name.slice(dot + 1),
    mtime: 0,
    size: 0,
    uri: `file:///vault/${path}`,
  };
}

test("template folder is a vault path; unset or escaping folders are refused", () => {
  assert.equal(templateFolder(" /Templates/ "), "Templates");
  assert.equal(templateFolder(""), undefined);
  assert.equal(templateFolder("../outside"), undefined);
});

test("lists Markdown files under the folder, sorted, named inside it", () => {
  const files = templateFiles(
    [
      file("Templates/Weekly.md"),
      file("Templates/meetings/Standup.md"),
      file("Templates/logo.png"),
      file("TemplatesOld/Daily.md"),
      file("Notes/Daily.md"),
    ],
    "Templates",
  );
  assert.deepEqual(
    files.map((item) => item.path),
    ["Templates/meetings/Standup.md", "Templates/Weekly.md"],
  );
  assert.deepEqual(
    templatePickItems(files, "Templates", "").map((item) => item.label),
    ["meetings/Standup", "Weekly"],
  );
  assert.deepEqual(
    templatePickItems(files, "Templates", "WEEK").map((item) => item.label),
    ["Weekly"],
  );
});

test("a variable that would break the template's YAML is written quoted in its value", () => {
  const template = [
    "---",
    "title: {{title}}",
    "aliases:",
    "  - {{title}} notes",
    "created: {{date}}",
    "---",
    "# {{title}}",
  ].join("\n");
  const text = expandTemplate(template, { title: "[draft] plan", now: NOW });
  assert.deepEqual(frontmatter(text)?.values, {
    title: "[draft] plan",
    aliases: ["[draft] plan notes"],
    created: "2026-11-05",
  });
  assert.ok(text.endsWith("---\n# [draft] plan"), text);
});

test("a template's YAML that stays valid is filled in as written", () => {
  const template = "---\ntitle: {{title}} # the note\n---\nBody";
  assert.equal(
    expandTemplate(template, { title: "Plan", now: NOW }),
    "---\ntitle: Plan # the note\n---\nBody",
  );
});

test("Y, YYY and GGGGG are written as Moment writes them", () => {
  assert.equal(formatLocalDate(NOW, "Y"), "2026");
  // Moment reads YYY as YY then Y.
  assert.equal(formatLocalDate(NOW, "YYY"), "262026");
  assert.equal(formatLocalDate(NOW, "GGGGG"), "02026");
  assert.deepEqual(unsupportedMomentTokens("Y YYY GGGGG"), []);
});

test("a backslash makes the token after it literal, as in Moment", () => {
  assert.equal(formatLocalDate(NOW, "\\YYYY-MM"), "YYYY-11");
  assert.equal(formatLocalDate(NOW, "\\L LL"), "L November 5, 2026");
  assert.equal(formatLocalDate(NOW, "D\\"), "5");
  assert.deepEqual(unsupportedMomentTokens("\\w"), []);
});

test("ISO weeks and day of year are right for years 0 to 99", () => {
  // 0050-01-01 was a Saturday (proleptic Gregorian): ISO week 52 of year 49.
  const date = new Date(0);
  date.setUTCFullYear(50, 0, 1);
  const fields = utcFields(date.getTime());
  assert.equal(formatMoment(fields, "GGGG-[W]WW DDDD").text, "0049-W52 001");
  date.setUTCFullYear(50, 11, 31);
  assert.equal(formatMoment(utcFields(date.getTime()), "DDD").text, "365");
});

test("a base's format() calls name the tokens VSCodian cannot write", async () => {
  const { parseBaseYaml, unsupportedBaseDateTokens } =
    await import("../../../src/markdown/bases");
  const base = parseBaseYaml(
    [
      "formulas:",
      '  week: file.ctime.format("gggg-[W]ww")',
      '  day: file.mtime.format("YYYY-MM-DD")',
      "views:",
      "  - type: table",
      "    name: All",
      "    filters:",
      '      and: [\'file.ctime.format("N") != ""\']',
    ].join("\n"),
  );
  assert.deepEqual(unsupportedBaseDateTokens(base), ["gggg", "ww", "N"]);
});

test("quoting a variable's value leaves the rest of the template's YAML as written", () => {
  const template = [
    "---",
    "title: {{title}}",
    "serial: 18446744073709551615 # exact",
    "ratio: 0.10000000000000000555",
    "---",
    "Body",
  ].join("\n");
  const text = expandTemplate(template, { title: "a: b", now: NOW });
  assert.equal(frontmatter(text)?.values?.title, "a: b");
  assert.ok(text.includes("serial: 18446744073709551615 # exact\n"), text);
  assert.ok(text.includes("ratio: 0.10000000000000000555\n"), text);
});

test("quoting a block value at the end of the properties keeps the closing --- on its own line", () => {
  for (const style of ["|", ">"]) {
    const template = `---\ntitle: '{{title}}'\ndescription: ${style}\n  {{title}}\n---\nBody`;
    const text = expandTemplate(template, { title: "Bob's", now: NOW });
    assert.deepEqual(frontmatter(text)?.values, {
      title: "Bob's",
      description: "Bob's\n",
    });
    assert.ok(text.endsWith("\n---\nBody"), text);
  }
});

test("a template may be a .markdown or .MD file, named without its extension", () => {
  const files = templateFiles(
    [
      file("Templates/Weekly.markdown"),
      file("Templates/Daily.MD"),
      file("Templates/notes.txt"),
    ],
    "Templates",
  );
  assert.deepEqual(
    templatePickItems(files, "Templates", "").map((item) => item.label),
    ["Daily", "Weekly"],
  );
});
