import assert from "node:assert/strict";
import test from "node:test";
import { parsePasted } from "../../../src/markdown/properties/dates/paste";
import type { DatePreferences } from "../../../src/markdown/properties/dates/preferences";

const preferences: DatePreferences = {
  dateFormat: "default",
  firstDayOfWeek: "default",
  use24HourTime: "default",
  locale: "en-US",
  language: "en",
};

test("pasted text is read as Obsidian reads it, or refused", () => {
  const no = undefined;
  const rows: [string, string | undefined, string | undefined][] = [
    ["2024-05-02", "2024-05-02", "2024-05-02T00:00:00"],
    ["5/2/2024", "2024-05-02", "2024-05-02T00:00:00"],
    ["  05/02/2024 ", "2024-05-02", "2024-05-02T00:00:00"],
    ["5/2/24", "2024-05-02", "2024-05-02T00:00:00"],
    ["5/2/70", "1970-05-02", "1970-05-02T00:00:00"],
    ["2024-05-02T09:07", "2024-05-02", "2024-05-02T09:07:00"],
    ["2024-05-02 09:07", "2024-05-02", "2024-05-02T09:07:00"],
    ["5/2/2024, 9:07 PM", no, "2024-05-02T21:07:00"],
    ["5/2/2024, 9:07PM", no, "2024-05-02T21:07:00"],
    ["5/2/2024, 9:07 p.m.", no, "2024-05-02T21:07:00"],
    ["5/2/2024, 21:07", no, "2024-05-02T21:07:00"],
    ["5/2/2024 9:07 PM", no, no],
    ["5/2/2024, 9", no, "2024-05-02T09:00:00"],
    ["05022024", "2024-05-02", "2024-05-02T00:00:00"],
    ["5/22024", no, no],
    ["2024/05/02", no, no],
    ["5-2-2024", no, no],
    ["2024-5-2", no, no],
    ["May 2, 2024", no, no],
    ["today", no, no],
    ["2024-02-30", no, no],
    ["13/01/2024", no, no],
    ["[[2024-05-02]]", no, no],
    ["2024-05-02 extra", no, no],
  ];
  for (const [text, date, datetime] of rows) {
    assert.equal(parsePasted(text, preferences, "date"), date, text);
    assert.equal(parsePasted(text, preferences, "datetime"), datetime, text);
  }
});

test("a chosen format decides the order of a pasted date", () => {
  const dayFirst = { ...preferences, dateFormat: "DD/MM/YYYY" as const };
  assert.equal(parsePasted("2/5/2024", dayFirst, "date"), "2024-05-02");
  assert.equal(
    parsePasted("5/2/2024 9:07 PM", dayFirst, "datetime"),
    "2024-02-05T21:07:00",
  );
  const yearFirst = { ...preferences, dateFormat: "YYYY-MM-DD" as const };
  assert.equal(parsePasted("02-05-2024", yearFirst, "date"), undefined);
});

test("a time with a zone becomes this machine's time", () => {
  const local = (text: string) => {
    const date = new Date(text);
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  };
  for (const [pasted, moment] of [
    ["2024-05-02T23:30:00Z", "2024-05-02T23:30:00Z"],
    ["2024-05-02 09:07+08:00", "2024-05-02T09:07:00+08:00"],
    ["2024-05-02T09:07:00.500-0500", "2024-05-02T09:07:00-05:00"],
    ["Thu, 02 May 2024 09:07:00 +0000", "2024-05-02T09:07:00Z"],
  ]) {
    assert.equal(
      parsePasted(pasted!, preferences, "datetime"),
      local(moment!),
      pasted,
    );
    assert.equal(
      parsePasted(pasted!, preferences, "date"),
      local(moment!).slice(0, 10),
    );
  }
});

test("a field accepts the text it shows itself", () => {
  const shown: [Partial<DatePreferences>, string, string][] = [
    [{ locale: "ko-KR" }, "2024. 5. 2. AM 9:07", "2024-05-02T09:07:00"],
    [
      { locale: "zh-CN", language: "zh-cn", use24HourTime: "off" },
      "2024/5/2 下午09:07",
      "2024-05-02T21:07:00",
    ],
    [{ locale: "en-GB" }, "02/05/2024, 09:07:30", "2024-05-02T09:07:30"],
    // Parts of the day written with combining marks.
    [{ language: "hi" }, "5/2/2024, 9:07 सुबह", "2024-05-02T09:07:00"],
    [{ language: "hi" }, "5/2/2024, 9:07 रात", "2024-05-02T21:07:00"],
    [{ locale: "vi-VN" }, "2/5/2024 21:07", "2024-05-02T21:07:00"],
  ];
  for (const [changes, text, stored] of shown) {
    assert.equal(
      parsePasted(text, { ...preferences, ...changes }, "datetime"),
      stored,
      text,
    );
  }
});
