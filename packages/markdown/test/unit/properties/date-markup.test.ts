import assert from "node:assert/strict";
import test from "node:test";
import { renderProperties } from "../../../src/plugins/properties/sheet-html";
import type { DatePreferences } from "../../../src/markdown/properties/dates/preferences";

const dates: DatePreferences = {
  dateFormat: "default",
  firstDayOfWeek: "default",
  use24HourTime: "default",
  locale: "en-US",
  language: "en",
};

const sheet = (yaml: string, types = {}) =>
  renderProperties(`---\n${yaml}\n---\n`, types, { dates });

/** The row's field as the reader sees it, hidden segments left out. */
const shown = (html: string) =>
  html
    .match(/data-date-field[^>]*>(.*?)<\/span><\/div>/s)![1]!
    .replace(/<span [^>]* hidden(?=[ >])[^>]*>[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, "");

test("a date is drawn as segments in the reader's format, not as a browser input", () => {
  const html = sheet("due: 2024-05-02");
  assert.doesNotMatch(html, /<input[^>]*type="date"/);
  assert.match(
    html,
    /data-property-input="due" data-property-kind="date"[^>]*data-value="2024-05-02"/,
  );
  assert.equal(shown(html), "5/2/2024");
  assert.match(html, /role="spinbutton"[^>]*data-segment="month"/);
  assert.equal(shown(sheet("at: 2024-05-02T09:07:00")), "5/2/2024, 9:07 AM");
  assert.equal(shown(sheet("at: 2024-05-02 09:07:30")), "5/2/2024, 9:07:30 AM");
});

test("an empty date shows its placeholders", () => {
  assert.equal(shown(sheet("due:", { due: "date" })), "M/D/YYYY");
  assert.equal(shown(sheet("at:", { at: "datetime" })), "M/D/YYYY, H:mm AM");
});

test("a date in a date and time field shows midnight, and a time is left out of a date", () => {
  const midnight = sheet("at: 2024-05-02", { at: "datetime" });
  assert.equal(shown(midnight), "5/2/2024, 12:00 AM");
  const day = sheet("due: 2024-05-02T09:07", { due: "date" });
  assert.equal(shown(day), "5/2/2024");
  for (const html of [midnight, day]) {
    assert.match(html, /metadata-property-warning-icon" hidden/);
  }
});

test("a time reads left to right as one, whichever way the date runs", () => {
  const html = renderProperties(
    "---\nat: 2024-05-02T09:07:00\n---\n",
    {},
    {
      dates: { ...dates, locale: "he-IL" },
    },
  );
  const run = html.match(/<span dir="ltr">(.*?)<\/span><\/span>/s)![1]!;
  assert.deepEqual(
    [...run.matchAll(/data-segment="(\w+)"/g)].map((found) => found[1]),
    ["hour", "minute", "second"],
  );
});
