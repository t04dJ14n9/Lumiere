import { t } from "@workshop/l10n";
import type { Budget } from "./budget";
import { elapsedMs } from "./dates";
import {
  addDurations,
  duration,
  parseDuration,
  scaleDuration,
  shiftDate,
} from "./duration";
import { BaseError, badOperator } from "./errors";
import { contentText, toText } from "./text";
import {
  NULL_VAL,
  bool,
  isText,
  isTruthy,
  list,
  num,
  str,
  typeName,
  type DateVal,
  type Duration,
  type RuntimeVal,
} from "./values";

/** `!` and unary `-`: an empty operand stays empty. */
export function unary(op: "!" | "-", arg: RuntimeVal): RuntimeVal {
  if (arg.kind === "null") {
    return arg;
  }
  if (op === "!") {
    return bool(!isTruthy(arg));
  }
  if (arg.kind !== "number") {
    throw new BaseError(t("Unable to negate {0}", toText(arg)));
  }
  return num(-arg.value);
}

export type ArithmeticOp = "+" | "-" | "*" | "/" | "%";

interface Operands {
  op: ArithmeticOp;
  left: RuntimeVal;
  right: RuntimeVal;
}

export function arithmetic(operands: Operands, budget: Budget): RuntimeVal {
  const { op, left, right } = operands;
  if (left.kind === "date") {
    return dateArithmetic(op, left, right, budget);
  }
  if (op === "+") {
    return add(left, right, budget);
  }
  if (left.kind === "null" || right.kind === "null") {
    return NULL_VAL;
  }
  if (left.kind === "duration") {
    return durationArithmetic(op, left, right);
  }
  if (left.kind !== "number" || right.kind !== "number") {
    throw badOperator(typeName(left), typeName(right));
  }
  return num(numeric(op, left.value, right.value));
}

function numeric(op: ArithmeticOp, a: number, b: number): number {
  switch (op) {
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return a / b;
    case "%":
      return a % b;
  }
}

/** Texts glued; an empty side adds nothing. */
function glue(left: RuntimeVal, right: RuntimeVal, budget: Budget): RuntimeVal {
  const a = left.kind === "null" ? "" : toText(left);
  const b = right.kind === "null" ? "" : toText(right);
  budget.allow(a.length + b.length);
  return str(a + b);
}

function add(left: RuntimeVal, right: RuntimeVal, budget: Budget): RuntimeVal {
  if (isText(left) || isText(right)) {
    return glue(left, right, budget);
  }
  if (left.kind === "null" || right.kind === "null") {
    return NULL_VAL;
  }
  if (left.kind === "list" && right.kind === "list") {
    budget.allow(left.items.length + right.items.length);
    return budget.built(list([...left.items, ...right.items]));
  }
  if (left.kind === "duration") {
    return durationArithmetic("+", left, right);
  }
  if (left.kind !== "number" || right.kind !== "number") {
    throw badOperator(typeName(left), typeName(right));
  }
  return num(left.value + right.value);
}

/** A duration plus or minus one, or scaled by a number. */
function durationArithmetic(
  op: ArithmeticOp,
  left: Extract<RuntimeVal, { kind: "duration" }>,
  right: RuntimeVal,
): RuntimeVal {
  if (right.kind === "duration" && (op === "+" || op === "-")) {
    return {
      kind: "duration",
      ...addDurations(left, right, op === "+" ? 1 : -1),
    };
  }
  if (right.kind === "number" && (op === "*" || op === "/")) {
    const factor = op === "*" ? right.value : 1 / right.value;
    return Number.isFinite(factor)
      ? { kind: "duration", ...scaleDuration(left, factor) }
      : NULL_VAL;
  }
  throw badOperator("Duration", typeName(right));
}

/** The time between two dates, which gives a date it is added to a time. */
function between(left: DateVal, right: DateVal, ms: number): Duration {
  const length = duration({ ms, timed: true });
  // Two days without times are whole days apart on the clock, not in time.
  return left.dateOnly && right.dateOnly
    ? length
    : { ...length, elapsed: true };
}

/** `date + "1M"`, `date - date`; only a date on the left shifts. */
function dateArithmetic(
  op: ArithmeticOp,
  left: DateVal,
  right: RuntimeVal,
  budget: Budget,
): RuntimeVal {
  if (op !== "+" && op !== "-") {
    if (right.kind === "null") {
      return NULL_VAL;
    }
    if (right.kind === "string" && parseDuration(right.value)) {
      throw new BaseError(t("Invalid date operator"));
    }
    throw badOperator("Date", typeName(right));
  }
  const sign = op === "+" ? 1 : -1;
  if (right.kind === "duration") {
    return shiftDate(left, right, sign);
  }
  if (isText(right)) {
    const written = parseDuration(contentText(right));
    if (written) {
      return shiftDate(left, written, sign);
    }
    if (op === "+") {
      return glue(left, right, budget);
    }
  }
  if (right.kind === "null") {
    return NULL_VAL;
  }
  if (op === "-" && right.kind === "date") {
    const ms = elapsedMs(left, right);
    return Number.isNaN(ms)
      ? NULL_VAL
      : { kind: "duration", ...between(left, right, ms) };
  }
  throw badOperator("Date", typeName(right));
}
