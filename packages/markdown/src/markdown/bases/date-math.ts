import { parseDurationMs, type RuntimeVal } from "./values";

type DateVal = Extract<RuntimeVal, { kind: "date" }>;

const DAY_MS = 86_400_000;

/** Arithmetic on a date or a duration, or undefined for any other operands. */
export function evalTimeArithmetic(
  op: string,
  left: RuntimeVal,
  right: RuntimeVal,
): RuntimeVal | undefined {
  if (left.kind === "duration") {
    return evalDurationArithmetic(op, left.ms, right);
  }
  const isShift = op === "+" || op === "-";
  return left.kind === "date" && isShift
    ? evalDateArithmetic(op, left, right)
    : undefined;
}

/** `duration ± duration`, and a duration scaled or divided by a number. */
function evalDurationArithmetic(
  op: string,
  ms: number,
  right: RuntimeVal,
): RuntimeVal | undefined {
  if (right.kind === "duration" && (op === "+" || op === "-")) {
    return { kind: "duration", ms: op === "+" ? ms + right.ms : ms - right.ms };
  }
  if (right.kind === "number" && op === "*") {
    return { kind: "duration", ms: ms * right.value };
  }
  if (right.kind === "number" && op === "/" && right.value !== 0) {
    return { kind: "duration", ms: ms / right.value };
  }
  return undefined;
}

function evalDateArithmetic(
  op: "+" | "-",
  left: DateVal,
  right: RuntimeVal,
): RuntimeVal | undefined {
  if (right.kind === "string") {
    const dur = parseDurationMs(right.value);
    if (dur !== undefined) {
      return shiftDate(left, op === "+" ? dur : -dur);
    }
  }
  if (right.kind === "duration") {
    return shiftDate(left, op === "+" ? right.ms : -right.ms);
  }
  if (op === "-" && right.kind === "date") {
    return { kind: "duration", ms: elapsedMs(left, right) };
  }
  return undefined;
}

/**
 * Whole days move a date without a time by the calendar: the day the clocks
 * change is not 24 hours long.
 */
function shiftDate(date: DateVal, durationMs: number): DateVal {
  const days = date.dateOnly ? Math.trunc(durationMs / DAY_MS) : 0;
  const shifted = new Date(date.ms);
  shifted.setDate(shifted.getDate() + days);
  return { ...date, ms: shifted.getTime() + durationMs - days * DAY_MS };
}

/** The time between two dates; two dates without times are whole days apart. */
function elapsedMs(left: DateVal, right: DateVal): number {
  if (!left.dateOnly || !right.dateOnly) {
    return left.ms - right.ms;
  }
  return wallClockMs(left.ms) - wallClockMs(right.ms);
}

/**
 * `ms` moved onto a clock that never changes, keeping the local date and the
 * time since that day began. A day whose midnight the clocks skip begins at
 * 01:00, which is not an hour past its date.
 */
function wallClockMs(ms: number): number {
  const d = new Date(ms);
  const date = [d.getFullYear(), d.getMonth(), d.getDate()] as const;
  return Date.UTC(...date) + (ms - new Date(...date).getTime());
}
