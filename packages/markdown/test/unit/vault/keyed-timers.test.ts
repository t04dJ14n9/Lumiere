import assert from "node:assert/strict";
import test from "node:test";
import { KeyedTimers } from "../../../src/plugins/vault/keyed-timers";

test("a timer set within a delay keeps the earlier of two times", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const pass = (ms: number) => {
    now += ms;
    t.mock.timers.tick(ms);
  };
  const timers = new KeyedTimers();
  const ran: string[] = [];
  timers.within("save", 30, () => ran.push("late"));
  timers.within("save", 2, () => ran.push("soon"));
  timers.within("save", 30, () => ran.push("later still"));
  pass(2);
  assert.deepEqual(ran, ["soon"]);
  pass(60);
  assert.deepEqual(ran, ["soon"], "one run for the three requests");
});
