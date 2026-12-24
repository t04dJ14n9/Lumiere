import assert from "node:assert/strict";
import test from "node:test";
import {
  addMonths,
  firstWeekday,
  monthCells,
  movedDay,
} from "../../../src/markdown/properties/dates/calendar";

const text = (day?: { year: number; month: number; day: number }) =>
  day && `${day.year}-${day.month}-${day.day}`;

test("the calendar shows six weeks from the chosen first day", () => {
  const cells = monthCells(2024, 5, 0);
  assert.equal(cells.length, 42);
  assert.equal(text(cells[0]), "2024-4-28");
  assert.equal(cells[0]!.isOutside, true);
  assert.equal(text(monthCells(2024, 5, 1)[0]), "2024-4-29");
  assert.equal(text(cells[41]), "2024-6-8");
});

test("the calendar stops at the years 0 and 9999", () => {
  assert.equal(monthCells(0, 1, 0)[0], undefined);
  assert.equal(text(monthCells(24, 1, 0).find((c) => !c!.isOutside)), "24-1-1");
  assert.equal(monthCells(9999, 12, 0)[41], undefined);
  assert.equal(addMonths({ year: 9999, month: 12, day: 1 }, 1), undefined);
});

test("the first column follows the setting, else the locale", () => {
  const of = (locale: string, firstDayOfWeek: "default" | "friday") =>
    firstWeekday({ locale, firstDayOfWeek });
  assert.equal(of("en-US", "default"), 0);
  assert.equal(of("de-DE", "default"), 1);
  assert.equal(of("zh-CN", "default"), 1);
  assert.equal(of("de-DE", "friday"), 5);
});

test("keys move by days, weeks, months and years", () => {
  const from = { year: 2024, month: 1, day: 31 };
  const to = (key: string, shiftKey = false, isRightToLeft = false) =>
    text(movedDay(from, { key, shiftKey }, { firstDay: 0, isRightToLeft }));
  assert.equal(to("ArrowRight"), "2024-2-1");
  assert.equal(to("ArrowRight", false, true), "2024-1-30");
  assert.equal(to("ArrowUp"), "2024-1-24");
  assert.equal(to("Home"), "2024-1-28");
  assert.equal(to("End"), "2024-2-3");
  assert.equal(to("PageDown"), "2024-2-29");
  assert.equal(to("PageUp", true), "2023-1-31");
  assert.equal(to("a"), undefined);
});

test("a month away keeps the day, or takes that month's last", () => {
  const from = { year: 2024, month: 11, day: 30 };
  assert.equal(text(addMonths(from, 3)), "2025-2-28");
  assert.equal(text(addMonths(from, -23)), "2022-12-30");
  assert.equal(
    text(addMonths({ year: 100, month: 1, day: 31 }, -2)),
    "99-11-30",
  );
  assert.equal(addMonths({ year: 0, month: 1, day: 1 }, -1), undefined);
});
