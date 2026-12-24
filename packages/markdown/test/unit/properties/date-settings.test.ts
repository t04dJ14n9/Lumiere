import assert from "node:assert/strict";
import test from "node:test";
import { config } from "../../../src/plugins/properties/manifest";

test("the date settings default to the system's way", () => {
  const { dateFormat, firstDayOfWeek, use24HourTime } = config.parse({});
  assert.deepEqual(
    { dateFormat, firstDayOfWeek, use24HourTime },
    {
      dateFormat: "default",
      firstDayOfWeek: "default",
      use24HourTime: "default",
    },
  );
  assert.equal(
    config.parse({ dateFormat: "DD.MM.YYYY" }).dateFormat,
    "DD.MM.YYYY",
  );
  assert.throws(() => config.parse({ use24HourTime: true }));
});
