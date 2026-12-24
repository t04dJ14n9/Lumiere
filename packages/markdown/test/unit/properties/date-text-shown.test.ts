import assert from "node:assert/strict";
import test from "node:test";
import { dateLayout } from "../../../src/markdown/properties/dates/layout";
import {
  DATE_FORMATS,
  type DatePreferences,
} from "../../../src/markdown/properties/dates/preferences";
import {
  formatDateValue,
  placeholder,
} from "../../../src/markdown/properties/dates/value";

const preferences = (
  changes: Partial<DatePreferences> = {},
): DatePreferences => ({
  dateFormat: "default",
  firstDayOfWeek: "default",
  use24HourTime: "default",
  locale: "en-US",
  language: "en",
  ...changes,
});

const empty = (of: DatePreferences, hasTime: boolean) =>
  dateLayout(of, hasTime)
    .parts.map((part) => {
      if ("literal" in part) {
        return part.isBeforeSecond ? "" : part.literal;
      }
      return part.name === "second" ? "" : placeholder(part, of);
    })
    .join("");

test("each date format orders, separates and pads a date as Obsidian does", () => {
  const rows = DATE_FORMATS.slice(1).map((dateFormat) => {
    const of = preferences({ dateFormat });
    return [
      formatDateValue("2024-05-02", of),
      formatDateValue("2024-05-02T09:07", of),
      formatDateValue("2024-05-02T09:07", { ...of, use24HourTime: "on" }),
      empty(of, false),
    ];
  });
  assert.deepEqual(rows, [
    ["2024-05-02", "2024-05-02 9:07 AM", "2024-05-02 09:07", "YYYY-MM-DD"],
    ["2024.05.02", "2024.05.02 9:07 AM", "2024.05.02 09:07", "YYYY.MM.DD"],
    ["2024/5/2", "2024/5/2 9:07 AM", "2024/5/2 09:07", "YYYY/M/D"],
    ["5/2/2024", "5/2/2024 9:07 AM", "5/2/2024 09:07", "M/D/YYYY"],
    ["2/5/2024", "2/5/2024 9:07 AM", "2/5/2024 09:07", "D/M/YYYY"],
    ["02/05/2024", "02/05/2024 9:07 AM", "02/05/2024 09:07", "DD/MM/YYYY"],
    ["02.05.2024", "02.05.2024 9:07 AM", "02.05.2024 09:07", "DD.MM.YYYY"],
    ["02-05-2024", "02-05-2024 9:07 AM", "02-05-2024 09:07", "DD-MM-YYYY"],
  ]);
});

test("the default format and clock are the system locale's", () => {
  const rows = [
    ["en-US", "en"],
    ["en-GB", "en"],
    ["de-DE", "en"],
    ["zh-CN", "en"],
    ["zh-CN", "zh-cn"],
    ["ja-JP", "en"],
    ["ko-KR", "en"],
  ].map(([locale, language]) => {
    const of = preferences({ locale: locale!, language: language! });
    return [
      formatDateValue("2024-05-02", of),
      formatDateValue("2024-05-02T09:07", of),
      formatDateValue("2024-05-02T09:07", { ...of, use24HourTime: "on" }),
      formatDateValue("2024-05-02T09:07", { ...of, use24HourTime: "off" }),
    ];
  });
  assert.deepEqual(rows, [
    ["5/2/2024", "5/2/2024, 9:07 AM", "5/2/2024, 09:07", "5/2/2024, 9:07 AM"],
    [
      "02/05/2024",
      "02/05/2024, 09:07",
      "02/05/2024, 09:07",
      "02/05/2024, 09:07 AM",
    ],
    [
      "02.05.2024",
      "02.05.2024, 09:07",
      "02.05.2024, 09:07",
      "02.05.2024, 09:07 AM",
    ],
    ["2024/5/2", "2024/5/2 09:07", "2024/5/2 09:07", "2024/5/2 AM09:07"],
    ["2024/5/2", "2024/5/2 09:07", "2024/5/2 09:07", "2024/5/2 上午09:07"],
    ["2024/05/02", "2024/05/02 9:07", "2024/05/02 9:07", "2024/05/02 AM9:07"],
    [
      "2024. 5. 2.",
      "2024. 5. 2. AM 9:07",
      "2024. 5. 2. 09:07",
      "2024. 5. 2. AM 9:07",
    ],
  ]);
  assert.equal(empty(preferences(), false), "M/D/YYYY");
  assert.equal(empty(preferences(), true), "M/D/YYYY, H:mm AM");
});

test("Chinese names the part of the day by the hour", () => {
  const of = preferences({ language: "zh-cn", dateFormat: "YYYY-MM-DD" });
  const word = (hour: number) =>
    formatDateValue(`2024-05-02T${String(hour).padStart(2, "0")}:00`, {
      ...of,
      use24HourTime: "off",
    })
      .slice("2024-05-02 ".length)
      .replace(/[\d:]/g, "")
      .trim();
  assert.deepEqual(
    [0, 5, 6, 8, 9, 11, 12, 13, 17, 18, 23].map(word),
    "凌晨 凌晨 早上 早上 上午 上午 中午 下午 下午 晚上 晚上".split(" "),
  );
});

test("seconds are never part of a shown value, and other text is left alone", () => {
  assert.equal(
    formatDateValue("2024-05-02T09:07:30", preferences()),
    "5/2/2024, 9:07 AM",
  );
  for (const text of ["tomorrow", "2024-02-30", "2024-05-02T09:07Z", ""]) {
    assert.equal(formatDateValue(text, preferences()), text);
  }
});

test("a locale that writes the time first still keeps the date apart from it", () => {
  const vi = preferences({ locale: "vi-VN" });
  assert.equal(formatDateValue("2024-05-02T21:07", vi), "2/5/2024 21:07");
  // Yoruba writes minutes with one digit; a field's minute has two.
  assert.equal(
    formatDateValue("2024-05-02T09:07", preferences({ locale: "yo-NG" })),
    "2/5/2024, 9:07",
  );
});
