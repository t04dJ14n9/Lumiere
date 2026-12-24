import assert from "node:assert/strict";
import test from "node:test";
import {
  currentDateTime,
  expandTemplateWithReport,
  formatLocalDate,
  newNoteText,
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

test("weeks of the English locale start on Sunday and hold January 1 in week 1", () => {
  const week = (year: number, month: number, day: number) =>
    formatLocalDate(new Date(year, month - 1, day), "gggg-[W]ww w wo gg");
  assert.equal(week(2025, 3, 4), "2025-W10 10 10th 25");
  assert.equal(week(2024, 12, 29), "2025-W01 1 1st 25");
  assert.equal(week(2024, 12, 28), "2024-W52 52 52nd 24");
  assert.equal(week(2027, 1, 1), "2027-W01 1 1st 27");
});

test("tokens VSCodian cannot write are reported and written as they are", () => {
  for (const format of ["YYYYY", "YYYYYY", "z", "zz"]) {
    assert.notDeepEqual(unsupportedMomentTokens(format), [], format);
  }
  const { text, unsupported } = expandTemplateWithReport(
    "{{date:YYYYYY [z]z}} {{time}}",
    { title: "T", now: NOW },
  );
  assert.equal(text, "YYYYYY zz 09:07");
  assert.deepEqual(unsupported, ["YYYYYY", "z"]);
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
    ctime: 0,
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
      '  week: file.ctime.format("YYYYYY-z")',
      '  day: file.mtime.format("YYYY-MM-DD")',
      "views:",
      "  - type: table",
      "    name: All",
      "    filters:",
      '      and: [\'file.ctime.format("zz") != ""\']',
    ].join("\n"),
  );
  assert.deepEqual(unsupportedBaseDateTokens(base), ["YYYYYY", "z", "zz"]);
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

test("a new note's template fills in only the date and the time", () => {
  const now = new Date(2026, 11, 24, 14, 5, 9);
  const cases: [string, string][] = [
    ["{{Date}}", "2026-12-24"],
    ["{{time}}", "14:05"],
    ["{{date:YYYY/MM}} {{time:HH.mm.ss}}", "2026/12 14.05.09"],
    ["{{time:YYYY}}", "2026"],
    ["{{date:}}", "2026-12-24"],
    ["{{{date}}}", "{2026-12-24}"],
    ["\\{{date}} `{{date}}`", "\\2026-12-24 `2026-12-24`"],
    ["{{date:[{]YYYY}}", "{2026"],
    ["{{date:MMMM dddd}}", "December Thursday"],
    ["{{ date }}", "{{ date }}"],
    ["{{date :YYYY}}", "{{date :YYYY}}"],
    ["{{datetime}} {{title}} {{author}}", "{{datetime}} {{title}} {{author}}"],
    ["{{date:YYYY\r\n}}", "{{date:YYYY\r\n}}"],
    ["{{date{{date}}", "{{date2026-12-24"],
    ["{{date:{YYYY}}}", "{2026}"],
    ["{{date:YYYY}}}}{{TIME}}", "2026}}14:05"],
    ["{{date:YYYY} {{time}}", "2026} {{ti54"],
  ];
  for (const [template, expected] of cases) {
    assert.equal(newNoteText(template, now, "en"), expected, template);
  }
  assert.equal(
    newNoteText("{{date:MMMM MMM dddd ddd dd}}", now, "zh-cn"),
    "十二月 12月 星期四 周四 四",
  );
});

test("a new note's long dates are the display language's own", () => {
  const now = new Date(2026, 11, 24, 14, 5, 9);
  const cases: [string, string, string][] = [
    ["zh-cn", "{{date:LL}}", "2026年12月24日"],
    ["zh-cn", "{{date:L LT}}", "2026/12/24 14:05"],
    ["zh-cn", "{{date:LLLL}}", "2026年12月24日星期四下午2点05分"],
    ["ru", "{{date:LL}}", "24 декабря 2026 г."],
    ["de", "{{date:LL}}", "24. Dezember 2026"],
    ["de", "{{date:[L] \\L}}", "L L"],
    ["en", "{{date:LL}}", "December 24, 2026"],
  ];
  for (const [language, template, expected] of cases) {
    assert.equal(newNoteText(template, now, language), expected, template);
  }
});

test("a month after its day takes the form a date uses", () => {
  const now = new Date(2026, 11, 24, 14, 5, 9);
  const cases: [string, string, string][] = [
    ["ru", "{{date:D MMMM YYYY}}", "24 декабря 2026"],
    ["ru", "{{date:DD [-] MMMM}}", "24 - декабря"],
    ["ru", "{{date:MMMM YYYY}}", "декабрь 2026"],
    ["ru", "{{date:MMMM D}}", "декабрь 24"],
    // Only spaces and bracketed words may stand between the two.
    ["ru", "{{date:D-MMMM-YYYY}}", "24-декабрь-2026"],
    ["ru", "{{date:D. MMMM}}", "24. декабрь"],
    // Moment's Polish looks for exactly `D MMMM`, and its Czech has the two
    // forms the other way round.
    ["pl", "{{date:DD MMMM}}", "24 grudnia"],
    ["pl", "{{date:Do MMMM}}", "24. grudzień"],
    ["cs", "{{date:D. MMMM}}", "24. prosince"],
    ["cs", "{{date:MMMM YYYY}}", "prosince 2026"],
    ["cs", "{{date:D MMMM YYYY}}", "24 prosinec 2026"],
    // Where the date writes the month as a number, the name stays.
    ["zh-cn", "{{date:D MMMM}}", "24 十二月"],
    ["cs", "{{date:D MMM}}", "24 pro"],
  ];
  for (const [language, template, expected] of cases) {
    assert.equal(newNoteText(template, now, language), expected, template);
  }
});

test("short weekday names and AM and PM in other languages", () => {
  const now = new Date(2026, 11, 24, 14, 5, 9);
  const cases: [string, string, string][] = [
    ["de", "{{date:dd}}", "Do"],
    ["pl", "{{date:dd}}", "Cz"],
    ["hu", "{{date:dd}}", "Cs"],
    ["zh-cn", "{{date:dd}}", "四"],
    ["ko", "{{date:dd}}", "목"],
    ["zh-cn", "{{time:A a}}", "下午 下午"],
    ["ja", "{{time:A}}", "午後"],
    ["de", "{{time:A a}}", "PM pm"],
  ];
  for (const [language, template, expected] of cases) {
    assert.equal(newNoteText(template, now, language), expected, template);
  }
});

test("week and era tokens are written as Moment writes them in English", () => {
  // Weeks start on Sunday, and week 1 holds January 1.
  const cases: [Date, string][] = [
    [new Date(2026, 11, 24), "2026-W52 52 52nd 26 02026 4"],
    [new Date(2026, 11, 26), "2026-W52 52 52nd 26 02026 6"],
    [new Date(2026, 11, 27), "2027-W01 1 1st 27 02027 0"],
    [new Date(2027, 0, 1), "2027-W01 1 1st 27 02027 5"],
  ];
  const format = "gggg-[W]ww w wo gg ggggg e";
  for (const [date, expected] of cases) {
    assert.equal(formatLocalDate(date, format), expected, String(date));
    assert.deepEqual(unsupportedMomentTokens(format), []);
  }
  assert.equal(
    formatLocalDate(NOW, "y yy yyyy yo N NNN NNNN NNNNN"),
    "2026 2026 2026 2026th AD AD Anno Domini AD",
  );
});

test("a new note's weeks are the display language's own", () => {
  // A Sunday: still week 52 where weeks start on Monday.
  const now = new Date(2026, 11, 27, 14, 5, 9);
  const cases: [string, string][] = [
    ["en", "2027-W01 0"],
    ["ja", "2027-W01 0"],
    ["de", "2026-W52 6"],
    ["zh-cn", "2026-W52 6"],
    // Week 1 holds January 1, and weeks start on Monday.
    ["tr", "2026-W52 6"],
  ];
  for (const [language, expected] of cases) {
    assert.equal(
      newNoteText("{{date:gggg-[W]ww e}}", now, language),
      expected,
      language,
    );
  }
  const monday = new Date(2026, 11, 28);
  assert.equal(newNoteText("{{date:gggg-w}}", monday, "tr"), "2027-1");
  assert.equal(newNoteText("{{date:gggg-w}}", monday, "de"), "2026-53");
});

test("a new note's ordinals, names and AM and PM follow the language", () => {
  const now = new Date(2026, 11, 24, 14, 5, 9);
  const cases: [string, string, string][] = [
    ["zh-cn", "{{date:Do Mo wo}}", "24日 12月 52周"],
    ["zh-tw", "{{date:Do wo MMMM}}", "24日 52週 十二月"],
    ["zh-tw", "{{time:LT A}}", "14:05 下午"],
    ["ja", "{{date:Do Mo}}", "24日 12"],
    ["ko", "{{date:Do Mo}}", "24일 12월"],
    ["de", "{{date:Do MMM ddd}}", "24. Dez. Do."],
    ["es", "{{date:Do MMM ddd}}", "24º dic. jue."],
    ["es", "{{date:DD-MMM-YYYY}}", "24-dic-2026"],
    ["it", "{{date:Do}}", "24º"],
    ["pt-br", "{{date:Do MMM ddd dd}}", "24º dez qui 5ª"],
    ["fr", "{{date:Do Mo wo}}", "24 12e 52e"],
    ["pl", "{{date:ddd dd}}", "czw Cz"],
    ["ru", "{{time:h:mm A}}", "2:05 дня"],
    ["ru", "{{date:D MMM}}", "24 дек."],
    ["ru", "{{date:Do wo DDDo}}", "24-го 52-я 358-й"],
    ["tr", "{{time:h:mm A a}}", "2:05 ÖS ös"],
    ["tr", "{{date:Do Mo dd}}", "24 12'nci Pe"],
  ];
  for (const [language, template, expected] of cases) {
    assert.equal(newNoteText(template, now, language), expected, template);
  }
  const june = new Date(2026, 5, 1);
  assert.equal(
    newNoteText("{{date:D MMM}}, {{date:MMM}}", june, "ru"),
    "1 июня, июнь",
  );
  assert.equal(newNoteText("{{date:Do}}", june, "fr"), "1er");
});

test("a new note's long dates are written as Moment's locales write them", () => {
  const now = new Date(2026, 11, 24, 14, 5, 9);
  const cases: [string, string, string][] = [
    ["zh-cn", "{{date:LLL}}", "2026年12月24日下午2点05分"],
    [
      "zh-cn",
      "{{date:lll}} {{date:llll}}",
      "2026年12月24日 14:05 2026年12月24日星期四 14:05",
    ],
    ["zh-tw", "{{date:LLL}}", "2026年12月24日 14:05"],
    ["ja", "{{date:LLLL}}", "2026年12月24日 木曜日 14:05"],
    ["ja", "{{date:l llll}}", "2026/12/24 2026年12月24日(木) 14:05"],
    ["ko", "{{date:LLL}}", "2026년 12월 24일 오후 2:05"],
    ["de", "{{date:LLLL}}", "Donnerstag, 24. Dezember 2026 14:05"],
    ["de", "{{date:llll}}", "Do., 24. Dez. 2026 14:05"],
    ["fr", "{{date:LLLL}}", "jeudi 24 décembre 2026 14:05"],
    ["es", "{{date:LLL}}", "24 de diciembre de 2026 14:05"],
    ["it", "{{date:LLLL}}", "giovedì 24 dicembre 2026 14:05"],
    ["pt-br", "{{date:LLL}}", "24 de dezembro de 2026 às 14:05"],
    ["ru", "{{date:LLL}}", "24 декабря 2026 г., 14:05"],
    ["pl", "{{date:LL}}", "24 grudnia 2026"],
    ["cs", "{{date:LLL}}", "24. prosince 2026 14:05"],
    ["cs", "{{date:l}}", "24. 12. 2026"],
    ["tr", "{{date:LLLL}}", "Perşembe, 24 Aralık 2026 14:05"],
  ];
  for (const [language, template, expected] of cases) {
    assert.equal(newNoteText(template, now, language), expected, template);
  }
});
