import assert from "node:assert/strict";
import test from "node:test";
import { digitValue } from "../../../src/markdown/properties/dates/digits";
import { DateFieldModel } from "../../../src/markdown/properties/dates/field";
import type {
  DateKind,
  DatePreferences,
} from "../../../src/markdown/properties/dates/preferences";

const NOW = new Date(2026, 11, 24, 15, 42, 30);

function field(
  stored: string,
  kind: DateKind = "date",
  changes: Partial<DatePreferences> = {},
) {
  const model = new DateFieldModel({
    kind,
    preferences: {
      dateFormat: "default",
      firstDayOfWeek: "default",
      use24HourTime: "default",
      locale: "en-US",
      language: "en",
      ...changes,
    },
    now: () => NOW,
  });
  model.load(stored);
  return model;
}

/** The field as text, `|` before the focused segment. */
function shown(model: DateFieldModel): string {
  let index = 0;
  return model.layout.parts
    .map((part) => {
      const views = model.view();
      if ("literal" in part) {
        const second = views.find((view) => view.name === "second");
        return part.isBeforeSecond && second!.isHidden ? "" : part.literal;
      }
      const view = views[index]!;
      const mark = index++ === model.active ? "|" : "";
      return view.isHidden ? "" : mark + view.text;
    })
    .join("");
}

const type = (model: DateFieldModel, text: string) =>
  [...text].forEach((char) => model.type(char));

test("typing a whole date moves on by itself, and the separator is swallowed", () => {
  const model = field("");
  type(model, "5/2/2024");
  assert.equal(shown(model), "5/2/|2024");
  assert.equal(model.leave(), "2024-05-02");
  type(model, "5");
  assert.equal(shown(model), "5/2/|YYY5");
});

test("a digit that would pass the segment's maximum is ignored", () => {
  const model = field("");
  type(model, "13");
  assert.equal(shown(model), "|1/D/YYYY");
  model.focus(0);
  type(model, "2");
  assert.equal(shown(model), "2/|D/YYYY");
  type(model, "3");
  assert.equal(shown(model), "2/|3/YYYY");
  type(model, "9");
  assert.equal(shown(model), "2/|3/YYYY");
  type(model, "1");
  assert.equal(shown(model), "2/31/|YYYY");
});

test("an unfinished segment keeps its placeholder in front, and a separator moves on", () => {
  const model = field("", "date", { dateFormat: "DD/MM/YYYY" });
  type(model, "1");
  assert.equal(shown(model), "|D1/MM/YYYY");
  type(model, ".");
  assert.equal(shown(model), "01/|MM/YYYY");
  type(model, "x/");
  assert.equal(shown(model), "01/|MM/YYYY");
  model.focus(2);
  type(model, "24");
  assert.equal(shown(model), "01/MM/|YY24");
  model.focus(0);
  assert.equal(shown(model), "|01/MM/0024");
});

test("digits of any script are typed as digits", () => {
  const model = field("");
  type(model, "５/٢/२०२४");
  assert.equal(model.leave(), "2024-05-02");
});

test("Up and Down step only their segment, wrapping, and never carry", () => {
  const model = field("2024-12-31");
  model.focus(1);
  model.step(1);
  assert.equal(shown(model), "12/|1/2024");
  model.step(-1);
  assert.equal(shown(model), "12/|31/2024");
  const time = field("2024-05-02T00:00:00", "datetime");
  time.focus(3);
  time.step(1);
  assert.equal(shown(time), "5/2/2024, |1:00 AM");
  const noon = field("2024-05-02T11:00:00", "datetime");
  noon.focus(3);
  noon.step(1);
  assert.equal(shown(noon), "5/2/2024, |12:00 AM");
  assert.equal(noon.leave(), "2024-05-02T00:00:00");
});

test("Up on an empty segment fills today's value", () => {
  const model = field("", "datetime");
  for (const [index, expected] of [
    [0, "|12/D/YYYY, H:mm AM"],
    [1, "12/|24/YYYY, H:mm AM"],
    [2, "12/24/|2026, H:mm AM"],
    [3, "12/24/2026, |3:mm PM"],
    [4, "12/24/2026, 3:|42 PM"],
  ] as const) {
    model.focus(index);
    model.step(1);
    assert.equal(shown(model), expected);
  }
});

test("Backspace empties a segment, then moves", () => {
  const model = field("2024-05-02");
  model.focus(1);
  model.erase(false);
  assert.equal(shown(model), "5/|D/2024");
  model.erase(false);
  assert.equal(shown(model), "|5/D/2024");
  model.erase(true);
  model.erase(true);
  assert.equal(shown(model), "M/|D/2024");
});

test("the whole date selected is emptied by a key, then typed into", () => {
  const model = field("2024-05-02");
  model.focus(2);
  model.selectAll();
  model.type("7");
  assert.equal(shown(model), "7/|D/YYYY");
  model.selectAll();
  model.erase(false);
  assert.equal(shown(model), "|M/D/YYYY");
});

test("an impossible date is brought in range when the field is left", () => {
  for (const [typed, saved] of [
    ["2312024", "2024-02-29"],
    ["4312024", "2024-04-30"],
    ["00002024", "2024-01-01"],
  ]) {
    const model = field("");
    type(model, typed!);
    assert.equal(model.leave(), saved, typed);
  }
});

test("a partly filled field goes back to the last date it held", () => {
  const model = field("2024-05-02");
  model.focus(1);
  type(model, "15");
  model.focus(0);
  model.erase(false);
  assert.equal(model.leave(), "2024-05-15");
  const emptied = field("2024-05-02");
  for (const index of [0, 1, 2]) {
    emptied.focus(index);
    emptied.erase(false);
  }
  assert.equal(emptied.leave(), "");
  emptied.focus(0);
  type(emptied, "7");
  assert.equal(emptied.leave(), "");
  const fresh = field("", "datetime");
  type(fresh, "5/2/2024");
  assert.equal(fresh.leave(), "");
});

test("a year is saved as typed, with four digits", () => {
  const model = field("2024-05-02");
  model.focus(2);
  type(model, "24");
  assert.equal(model.leave(), "0024-05-02");
});

test("a missing AM or PM counts as AM", () => {
  const model = field("2024-05-02T21:07:00", "datetime");
  model.focus(6);
  assert.equal(model.view()[6]!.name, "dayPeriod");
  model.erase(false);
  assert.equal(model.leave(), "2024-05-02T09:07:00");
  const fresh = field("", "datetime");
  type(fresh, "5/2/2024 9:07");
  assert.equal(fresh.leave(), "2024-05-02T09:07:00");
});

test("a letter sets AM or PM, and 00 on a 12-hour clock is 12", () => {
  const model = field("2024-05-02T09:07:00", "datetime");
  model.focus(6);
  type(model, "Pm");
  assert.equal(model.leave(), "2024-05-02T21:07:00");
  type(model, "a");
  assert.equal(model.leave(), "2024-05-02T09:07:00");
  model.focus(3);
  type(model, "00");
  assert.equal(model.leave(), "2024-05-02T00:07:00");
});

test("a Chinese part of the day typed before the hour fits the hour", () => {
  const model = field("", "datetime", {
    locale: "zh-CN",
    language: "zh-cn",
    use24HourTime: "off",
  });
  type(model, "2024/5/2 下午");
  assert.equal(model.view()[model.active]!.name, "hour");
  type(model, "0907");
  assert.equal(model.leave(), "2024-05-02T21:07:00");
  const night = field("", "datetime", {
    locale: "zh-CN",
    language: "ru",
    use24HourTime: "off",
  });
  type(night, "2024/5/2 ноч");
  type(night, "0200");
  assert.equal(night.leave(), "2024-05-02T02:00:00");
});

test("a typed part of the day is only for the hour reached straight from it", () => {
  const preferences = {
    locale: "zh-CN",
    language: "ru",
    use24HourTime: "off",
  } as const;
  const night = () => field("2024-05-02T09:07:00", "datetime", preferences);
  // Segments: year, month, day, AM or PM, hour, minute.
  const straight = night();
  straight.focus(3);
  type(straight, "ноч");
  // As a press on the hour does, which focuses it twice.
  straight.focus(4);
  straight.focus(4);
  type(straight, "11");
  assert.equal(straight.leave(), "2024-05-02T23:07:00");

  // From the minute back to the hour, the word is forgotten.
  straight.focus(4);
  type(straight, "02");
  assert.equal(straight.leave(), "2024-05-02T14:07:00");

  const stepped = night();
  stepped.focus(3);
  type(stepped, "ноч");
  stepped.step(1);
  stepped.step(1);
  // 9 is no night hour, so AM; 11 would be, but stepping leaves AM or PM.
  assert.equal(stepped.leave(), "2024-05-02T11:07:00");
});

test("nothing brings a typed AM or PM back", () => {
  const actions: ((model: DateFieldModel) => void)[] = [
    (model) => model.pickHour(9),
    (model) => {
      model.pickMinute(7);
      model.pickHour(9);
    },
    (model) => {
      model.pickDay(2024, 5, 2);
      model.pickHour(9);
    },
    (model) => model.erase(false),
  ];
  for (const act of actions) {
    const model = field("2024-05-02T09:07:00", "datetime");
    model.focus(6);
    type(model, "p");
    act(model);
    model.focus(3);
    const before = model.view()[6]!.text;
    model.step(1);
    assert.equal(model.view()[6]!.text, before, String(act));
  }
});

test("a typed 0 stepped down goes to the maximum, up to the minimum", () => {
  for (const [index, delta, expected] of [
    [0, -1, "|12/2/2024"],
    [0, 1, "|1/2/2024"],
    [1, -1, "5/|31/2024"],
    [1, 1, "5/|1/2024"],
  ] as const) {
    const model = field("2024-05-02");
    model.focus(index);
    type(model, "0");
    model.step(delta);
    assert.equal(shown(model), expected);
  }
});

test("Clear starts again at the first segment, Now stays where it was", () => {
  const cleared = field("2024-05-02");
  cleared.focus(1);
  cleared.clear();
  assert.equal(shown(cleared), "|M/D/YYYY");
  const now = field("", "datetime");
  now.focus(1);
  now.pickToday();
  assert.equal(shown(now), "12/|24/2026, 3:42 PM");
});

test("digits are read in every numbering system, and nothing else is one", () => {
  assert.deepEqual(
    ["0", "７", "٣", "۴", "९", "๒", "𝟘"].map(digitValue),
    [0, 7, 3, 4, 9, 2, 0],
  );
  assert.deepEqual(
    ["a", " ", "一", "½", "²"].map(digitValue),
    Array(5).fill(undefined),
  );
});

test("seconds show for a value that has them and are kept", () => {
  const model = field("2024-05-02T09:07:30", "datetime");
  assert.equal(shown(model), "|5/2/2024, 9:07:30 AM");
  model.pickMinute(10);
  assert.equal(shown(model), "|5/2/2024, 9:10:00 AM");
  assert.equal(shown(field("2024-05-02T09:07:00", "datetime")).length, 18);
});

test("a save writes only a finished, possible value", () => {
  const model = field("2024-05-02");
  model.focus(1);
  model.type("1");
  assert.equal(model.settledValue(), undefined);
  model.type("5");
  assert.equal(model.settledValue(), "2024-05-15");
  model.focus(0);
  model.erase(false);
  assert.equal(model.settledValue(), undefined);
  type(model, "2");
  model.focus(1);
  type(model, "30");
  assert.equal(model.settledValue(), undefined, "30 February is not written");
  assert.equal(model.leave(), "2024-02-29");
});

test("a picked day keeps the time, or starts a new one at midnight", () => {
  const kept = field("2024-05-02T09:07:00", "datetime");
  kept.pickDay(2024, 6, 1);
  assert.equal(kept.leave(), "2024-06-01T09:07:00");
  assert.equal(kept.view()[kept.active]!.name, "hour");
  const fresh = field("", "datetime");
  fresh.pickDay(2024, 6, 1);
  assert.equal(fresh.leave(), "2024-06-01T00:00:00");
});

test("picking a time fills today, and saves once hour and minute are in", () => {
  const model = field("", "datetime");
  model.pickHour(21);
  assert.equal(model.leave(), "");
  model.pickMinute(5);
  assert.equal(model.leave(), "2026-12-24T21:05:00");
  const now = field("", "datetime");
  now.pickToday();
  assert.equal(now.leave(), "2026-12-24T15:42:00");
  now.clear();
  assert.equal(now.leave(), "");
});

test("copy gives the stored form of the last complete value", () => {
  const model = field("2024-05-02T09:07:00", "datetime");
  assert.equal(model.copyText, "2024-05-02T09:07:00");
  model.focus(0);
  model.erase(false);
  assert.equal(model.copyText, "2024-05-02T09:07:00");
  assert.equal(field("").copyText, "");
});
