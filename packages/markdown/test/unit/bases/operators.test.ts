import test from "node:test";
import assert from "node:assert/strict";
import { results } from "./vault";

const check = (
  rows: readonly (readonly [string, string])[],
  run?: Parameters<typeof results>[1],
) => assert.deepEqual(results(rows, run), rows);

const bad = (left: string, right: string) =>
  `Error: Invalid operator between ${left} and ${right}`;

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

test("durations are read with whole numbers and case-sensitive units", () => {
  check([
    ['duration("-1 day")', "a day"],
    ['duration("2weeks")', "14 days"],
    ['duration("P1Y2M3DT4H5M6S")', "a year"],
    ['duration(" 1d")', "empty"],
    ['duration("1d ")', "empty"],
    ['duration("+1d")', "empty"],
    ['duration("1  d")', "empty"],
    ['duration("1d1h")', "empty"],
    ['duration("1ms")', "empty"],
    ['date("2025-01-31") + " OPTION"', "2025-01-31"],
  ]);
});

test("a duration on the right moves a date by its calendar parts", () => {
  check([
    ['date("2025-01-31") + "1M"', "2025-03-03"],
    ['date("2025-01-31") + "1 month"', "2025-03-03"],
    ['date("2025-03-31") - "1M"', "2025-03-03"],
    ['date("2024-02-29") + "1y"', "2025-03-01"],
    ['date("2024-02-29") - "1 year"', "2023-03-01"],
    ['date("2025-01-31") + "2 weeks"', "2025-02-14"],
    ['date("2025-01-31") + "-1d"', "2025-01-30"],
    ['date("2024-12-01") + "1M" + "4h" + "3m"', "2025-01-01T04:03:00"],
    ['date("2025-01-31") + "1h"', "2025-01-31T01:00:00"],
    ['date("2025-01-31") + "0m"', "2025-01-31T00:00:00"],
    ['date("2025-01-31") + "1y"', "2026-01-31"],
    ['due + "1M"', "2025-03-03"],
    ['date("2025-01-31") + duration("1M")', "2025-03-03"],
    ['date("2025-01-31") + "abc"', "2025-01-31abc"],
    ['date("2025-01-31 10:00") + "abc"', "2025-01-31T10:00:00abc"],
    ['date("2025-01-31") - "abc"', bad("Date", "String")],
    ['"1d" + date("2025-01-31")', "1d2025-01-31"],
    ['duration("1d") + date("2025-01-31")', bad("Duration", "Date")],
  ]);
});

test("adding a day keeps the time of day across a clock change", () => {
  inTimeZone("America/New_York", () => {
    check([
      ['date("2026-03-07 12:00") + "1d"', "2026-03-08T12:00:00"],
      ['date("2026-03-07") + "1d"', "2026-03-08"],
      ['(date("2026-03-09") - date("2026-03-07")).days', "2"],
      [
        'date("2026-10-31") + (date("2026-11-03") - date("2026-10-31"))',
        "2026-11-03T00:00:00",
      ],
    ]);
  });
});

test("duration words", () => {
  const rows: [number, string][] = [
    [0, "a few seconds"],
    [44, "a few seconds"],
    [45, "a minute"],
    [89, "a minute"],
    [90, "2 minutes"],
    [44 * 60, "44 minutes"],
    [45 * 60, "an hour"],
    [89 * 60, "an hour"],
    [21 * 3600, "21 hours"],
    [22 * 3600, "a day"],
    [35 * 3600, "a day"],
    [36 * 3600, "2 days"],
    [25 * 86400, "25 days"],
    [26 * 86400, "a month"],
    [45 * 86400, "a month"],
    [46 * 86400, "2 months"],
    [300 * 86400, "10 months"],
    [330 * 86400, "a year"],
    [500 * 86400, "a year"],
    [700 * 86400, "2 years"],
  ];
  check(rows.map(([seconds, text]) => [`duration("${seconds}s")`, text]));
  check([
    ['date("2025-02-01") - date("2025-01-01")', "a month"],
    ['date("2025-01-01") - date("2025-02-01")', "a month"],
  ]);
});

test("duration fields and arithmetic", () => {
  check([
    ['(date("2025-01-09") - date("2025-01-01")).weeks', "1.1428571428571428"],
    ['(date("2025-01-09") - date("2025-01-01")).days', "8"],
    ['(date("2025-01-01") - date("2025-01-09")).days', "-8"],
    ['(date("2025-03-01") - date("2025-01-01")).months.round(1)', "1.9"],
    ['duration("2y").years', "2"],
    ['duration("1d").day', 'Error: Cannot find "day" on type Duration'],
    [
      'duration("1d").round()',
      'Error: Cannot find function "round" on type Duration',
    ],
    ['duration("1d") * 2', "2 days"],
    ['2 * duration("1d")', bad("Number", "Duration")],
    ['duration("1d") + duration("1h")', "a day"],
    ['(duration("1d") + duration("1h")).hours', "25"],
    ['duration("1d") / 2', "12 hours"],
    ['(duration("1d") / 2).hours', "0"],
    ['date("2025-01-10") + duration("1d") / 2', "2025-01-10"],
    ['date("2025-01-10") - duration("1d") / 2', "2025-01-09"],
    ['(date("2025-01-02") - date("2025-01-01")) / 2', "12 hours"],
    ['duration("1d") + "1h"', "a day1h"],
    ['duration("1d") + 1', bad("Duration", "Number")],
    ['duration("1d") * duration("1d")', bad("Duration", "Duration")],
    ['duration("1d") % 2', bad("Duration", "Number")],
    ['duration("1d") - "1h"', bad("Duration", "String")],
    ['-duration("1d")', "Error: Unable to negate a day"],
    ['duration("1d") == "24h"', "true"],
    ['duration("1d") > "12h"', "true"],
    ['duration("1d") > 1000', "true"],
    ['duration("1d") == 86400000', "false"],
    ['"12h" < duration("1d")', "false"],
  ]);
});

test("precedence, literals and numbers", () => {
  check([
    ["1 + 2 * 3", "7"],
    ["true || false && false", "true"],
    ["3 > 2 > 1", "false"],
    ["1.5 + .5 + 1.", "3"],
    ["'a\\tb'.length", "3"],
    ["'it\\'s'", "it's"],
    ["-5 % 3", "-2"],
    ["1/0", "Infinity"],
    ["-1/0", "-Infinity"],
    ["0/0", "NaN"],
    ["5 % 0", "NaN"],
    ["0.1+0.2", "0.30000000000000004"],
    ["[1] + [2]", "[1,2]"],
    ["[1] - [2]", bad("List", "List")],
  ]);
});

test("plus glues texts, and empty operands empty the rest", () => {
  check([
    ['1 + "2"', "12"],
    ['true + "x"', "truex"],
    ['"a" + [1,2]', "a1, 2"],
    ['foo + "a"', "a"],
    ['"x" + 1/3', "x0.3333333333333333"],
    ['rel + "!"', "[[Alien]]!"],
    ["foo + 1", "empty"],
    ["foo - 1", "empty"],
    ["foo * 2", "empty"],
    ["1 / foo", "empty"],
    ["-foo", "empty"],
    ["foo + foo", "empty"],
    ['date("2025-01-01") - foo', "empty"],
    ['foo + "1d"', "1d"],
    ['"1" - 1', bad("String", "Number")],
    ["true + 1", bad("Boolean", "Number")],
    ["[1] + 2", bad("List", "Number")],
    ['-"a"', "Error: Unable to negate a"],
    ['date("2025-01-01") * 2', bad("Date", "Number")],
    ['date("2025-01-01") * "1d"', "Error: Invalid date operator"],
    ['date("2025-01-01") + 1', bad("Date", "Number")],
  ]);
});

test("equality", () => {
  const same = [
    '1 == "1"',
    "1 == true",
    '"" == 0',
    '"" == false',
    '"0" == false',
    "foo == foo",
    "[1] == 1",
    "[1,2] == [1,2]",
    "[file] == file",
    'date("2025-01-01 10:00") == date("2025-01-01")',
    "today() == now()",
    'due == "2025-01-31"',
    'link("alien") == link("Alien")',
    'link("Alien","x") == link("Alien")',
    'link("Nope") == "Nope"',
    'link("Alien#h") == file("Alien")',
    'rel == "Alien"',
    'rel == "[[Alien]]"',
    'rel == "[[alien]]"',
    'rel == file("Alien")',
    '[rel].contains("Alien")',
    '[rel].contains("[[Alien]]")',
    '[rel].contains(file("Alien"))',
    'file == "Books/Dune.md"',
    'status != "x"',
    'foo != "Done"',
  ];
  const different = [
    '"a" == "A"',
    'foo == ""',
    "foo == 0",
    "foo == false",
    "foo == []",
    "[1,2] == [2,1]",
    'date("2025-01-01 10:00") == date("2025-01-01 11:00")',
    'link("Nope") == link("nope")',
    'link("Alien#h") == link("Alien")',
    'rel == "alien"',
    'rel == "Alien.md"',
    'alias == "the alien"',
    'file == "Dune"',
  ];
  check([
    ...same.map((source) => [source, "true"] as const),
    ...different.map((source) => [source, "false"] as const),
  ]);
});

test("order", () => {
  check([
    ["foo < 1", "empty"],
    ["foo >= foo", "empty"],
    ['date("2025-03-04 10:00") > date("2025-03-04")', "true"],
    ['date("2025-03-05") > "2025-03-04"', "true"],
    ['"2025-03-05" > date("2025-03-04")', "false"],
    ['10 < "9"', "false"],
    ['9 < "10"', "true"],
    ['"10" < "9"', "true"],
    ['"B" < "a"', "true"],
    ["true > false", "true"],
    ["true > 0", "false"],
  ]);
});

test("not, and, or", () => {
  check([
    ["!foo", "empty"],
    ["!!foo", "empty"],
    ["!0", "true"],
    ["!es", "true"],
    ["!done", "true"],
    ['!"a"', "false"],
    ["foo || 0", "false"],
    ["foo && true", "false"],
    ["false && nope()", "false"],
    ["true || nope()", "true"],
  ]);
});

test("a runaway formula stops and says so", () => {
  const long = "[1,2,3,4,5,6,7,8,9,10]";
  const tooLong = "Error: This formula makes a value longer than 100000.";
  check([
    ['"x".repeat(100001)', tooLong],
    ['"x".repeat(1000000000)', tooLong],
    [`(${long} + ${long}).reduce(acc + acc, "a")`, tooLong],
    ['"a".repeat(1000).replace(/a/g, "b".repeat(1000))', tooLong],
    [
      `${long}.reduce(${long}.reduce(${long}.reduce(${long}.reduce(${long}.reduce(${long}.reduce(acc + 1, acc), acc), acc), acc), acc), 0)`,
      "Error: This formula does too much work.",
    ],
  ]);
});

test("hours, minutes and seconds move the wall clock", () => {
  inTimeZone("America/New_York", () => {
    check([
      ['date("2025-03-08") + "48h"', "2025-03-10T00:00:00"],
      ['date("2025-03-08 12:00") + "24h"', "2025-03-09T12:00:00"],
      ['date("2025-11-02") + "90m"', "2025-11-02T01:30:00"],
      ['date("2025-11-03") - "48h"', "2025-11-01T00:00:00"],
      // The time between two dates stays the time that passed.
      [
        'date("2025-03-08 12:00") + (date("2025-03-09 12:00") - date("2025-03-08 12:00"))',
        "2025-03-09T12:00:00",
      ],
      ['(date("2025-03-09 12:00") - date("2025-03-08 12:00")).hours', "23"],
    ]);
  });
});

test("adding the time between two dates gives a date with a time", () => {
  check([
    [
      'date("2025-01-31") + (date("2025-01-02") - date("2025-01-01"))',
      "2025-02-01T00:00:00",
    ],
    [
      'date("2025-01-31") - (date("2025-01-02") - date("2025-01-01"))',
      "2025-01-30T00:00:00",
    ],
  ]);
});
