import { t } from "@workshop/l10n";
import { parseExpr, type ExprNode } from "./ast";
import { equals, order } from "./compare";
import type { EvalContext } from "./context";
import {
  BaseError,
  BaseSyntaxError,
  argumentCount,
  argumentType,
  missingField,
  missingFunction,
} from "./errors";
import { readFileField } from "./file-fields";
import { callFunction } from "./functions";
import { GLOBAL_FUNCTIONS } from "./global-functions";
import { LAMBDAS, callLambda } from "./lambdas";
import { item, member } from "./members";
import { callMethod } from "./methods";
import { arithmetic, unary } from "./operators";
import {
  propertiesObject,
  propertyKey,
  readNoteProperty,
} from "./property-values";
import { stripPropertyPrefix, normalizePropertyId } from "./parse";
import { contentText } from "./text";
import type { BaseFilter } from "./types";
import {
  NULL_VAL,
  bool,
  isTruthy,
  list,
  num,
  str,
  typeName,
  type RuntimeVal,
} from "./values";

export function createEvalContext(
  options: Omit<EvalContext, "formulaCache" | "formulaStack">,
): EvalContext {
  return { ...options, formulaCache: new Map(), formulaStack: new Set() };
}

/** A column's value: a formula's failure is a value of its own. */
export function evalPropertyById(propId: string, ctx: EvalContext): RuntimeVal {
  const normalized = normalizePropertyId(propId);
  const name = stripPropertyPrefix(normalized);
  if (normalized.startsWith("formula.")) {
    ctx.budget.begin();
    const key = propertyKey(Object.keys(ctx.formulas), name);
    return key === undefined ? NULL_VAL : formulaResult(key, ctx);
  }
  if (!ctx.entry) {
    return NULL_VAL;
  }
  return normalized.startsWith("file.")
    ? (readFileField(ctx.entry, name) ?? NULL_VAL)
    : readNoteProperty(ctx.entry, name);
}

/** A source's value, or the failure it ends in. */
export function evalSource(source: string, ctx: EvalContext): RuntimeVal {
  try {
    return evaluate(parseExpr(source), ctx);
  } catch (error) {
    // Anything else thrown, as by a stack run out, is a failure to show too.
    const message = error instanceof Error ? error.message : String(error);
    return error instanceof BaseSyntaxError
      ? { kind: "error", message, syntax: true }
      : { kind: "error", message };
  }
}

function formulaResult(name: string, ctx: EvalContext): RuntimeVal {
  const cached = ctx.formulaCache.get(name);
  if (cached) {
    return cached;
  }
  if (ctx.formulaStack.has(name)) {
    throw new BaseError(t("Infinite loop detected in formula"));
  }
  ctx.formulaStack.add(name);
  // A formula sees the row, not the names of the lambda that asked for it.
  const row = ctx.locals ? { ...ctx, locals: undefined } : ctx;
  const read = evalSource(ctx.formulas[name]!, row);
  // One that does not parse is empty wherever it is used.
  const result = read.kind === "error" && read.syntax ? NULL_VAL : read;
  ctx.formulaStack.delete(name);
  ctx.budget.keep(result);
  ctx.formulaCache.set(name, result);
  return result;
}

/** `formula.x` in an expression: a failure fails what reads it. */
function readFormula(name: string, ctx: EvalContext): RuntimeVal {
  if (!ctx.entry) {
    return NULL_VAL;
  }
  const key = propertyKey(Object.keys(ctx.formulas), name);
  if (key === undefined) {
    throw missingField(name, "Formulas");
  }
  const result = formulaResult(key, ctx);
  if (result.kind === "error") {
    throw new BaseError(result.message);
  }
  return result;
}

/** A file is kept by a filter's statement when it is truthy. */
export function evalFilter(filter: BaseFilter, ctx: EvalContext): boolean {
  switch (filter.kind) {
    case "expr":
      return statementHolds(filter.expr, ctx);
    case "and":
      return filter.items.every((item) => evalFilter(item, ctx));
    case "or":
      return filter.items.some((item) => evalFilter(item, ctx));
    case "not":
      return !filter.items.some((item) => evalFilter(item, ctx));
  }
}

/** A statement that does not parse is false; any other failure is thrown. */
function statementHolds(source: string, ctx: EvalContext): boolean {
  ctx.budget.begin();
  const result = evalSource(source, ctx);
  if (result.kind === "error" && !result.syntax) {
    throw new BaseError(result.message);
  }
  return isTruthy(result);
}

export function evaluate(node: ExprNode, ctx: EvalContext): RuntimeVal {
  ctx.budget.spend();
  switch (node.kind) {
    case "literal":
      return literal(node.value);
    case "regexp":
      return { kind: "regexp", regex: new RegExp(node.pattern, node.flags) };
    case "list":
      return ctx.budget.built(
        list(node.items.map((entry) => evaluate(entry, ctx))),
      );
    case "ident":
      return identifier(node.name, ctx);
    case "unary":
      return unary(node.op, evaluate(node.arg, ctx));
    case "binary":
      return binary(node, ctx);
    case "member":
      return memberNode(node, ctx);
    case "index":
      return indexNode(node, ctx);
    case "call":
      return callNode(node, ctx);
  }
}

/** A text written in a formula is a text, never a link or a date. */
export function literal(value: string | number | boolean | null): RuntimeVal {
  if (typeof value === "string") {
    return str(value);
  }
  if (typeof value === "number") {
    return num(value);
  }
  return value === null ? NULL_VAL : bool(value);
}

/** `this`, `note`, `file` and `formula` win over properties so named. */
function identifier(name: string, ctx: EvalContext): RuntimeVal {
  const local = ctx.locals?.get(name);
  if (local) {
    return local;
  }
  const { entry } = ctx;
  if (!entry) {
    return NULL_VAL;
  }
  switch (name.toLowerCase()) {
    case "file":
      return { kind: "file", entry };
    case "this":
      return { kind: "this", entry: ctx.thisEntry ?? entry };
    case "note":
      return propertiesObject(entry);
    case "formula":
      return NULL_VAL;
    default:
      return readNoteProperty(entry, name);
  }
}

/** `formula.x` and `formula["x"]` name a formula, not a field of a value. */
const isFormulas = (node: ExprNode, ctx: EvalContext) =>
  node.kind === "ident" &&
  node.name.toLowerCase() === "formula" &&
  !ctx.locals?.has(node.name);

function memberNode(
  node: Extract<ExprNode, { kind: "member" }>,
  ctx: EvalContext,
): RuntimeVal {
  if (isFormulas(node.object, ctx)) {
    return readFormula(node.property, ctx);
  }
  // Without gathering all of the note's properties for the one.
  if (node.object.kind === "ident" && node.object.name === "note") {
    return ctx.entry ? readNoteProperty(ctx.entry, node.property) : NULL_VAL;
  }
  return member(evaluate(node.object, ctx), node.property, ctx);
}

/** `value[at]`; `formula["a name"]` is that formula. */
function indexNode(
  node: Extract<ExprNode, { kind: "index" }>,
  ctx: EvalContext,
): RuntimeVal {
  if (isFormulas(node.object, ctx)) {
    const name = evaluate(node.index, ctx);
    return name.kind === "null" ? name : readFormula(contentText(name), ctx);
  }
  return item(evaluate(node.object, ctx), evaluate(node.index, ctx), ctx);
}

function binary(
  node: Extract<ExprNode, { kind: "binary" }>,
  ctx: EvalContext,
): RuntimeVal {
  const left = evaluate(node.left, ctx);
  const { op } = node;
  if (op === "&&") {
    return bool(isTruthy(left) && isTruthy(evaluate(node.right, ctx)));
  }
  if (op === "||") {
    return bool(isTruthy(left) || isTruthy(evaluate(node.right, ctx)));
  }
  const right = evaluate(node.right, ctx);
  // Comparing or joining two long values goes through both.
  ctx.budget.read(left, right);
  if (op === "==" || op === "!=") {
    return bool(equals(left, right, ctx) === (op === "=="));
  }
  if (op === "<" || op === ">" || op === "<=" || op === ">=") {
    return relational(op, left, right, ctx);
  }
  return arithmetic({ op, left, right }, ctx.budget);
}

const HOLDS = {
  "<": (sign: number) => sign < 0,
  ">": (sign: number) => sign > 0,
  "<=": (sign: number) => sign <= 0,
  ">=": (sign: number) => sign >= 0,
};

function relational(
  op: keyof typeof HOLDS,
  left: RuntimeVal,
  right: RuntimeVal,
  ctx: EvalContext,
): RuntimeVal {
  if (left.kind === "null" || right.kind === "null") {
    return NULL_VAL;
  }
  const sign = order(left, right, ctx);
  return bool(sign !== undefined && HOLDS[op](sign));
}

type CallNode = Extract<ExprNode, { kind: "call" }>;

/**
 * `if`, evaluating only the branch it takes. Written any other way, as `IF`,
 * Obsidian wants a true or false condition.
 */
function ifFunction(
  name: string,
  [condition, then, otherwise]: ExprNode[],
  ctx: EvalContext,
): RuntimeVal {
  const test = evaluate(condition!, ctx);
  if (name !== "if" && test.kind !== "boolean") {
    throw argumentType(name, "condition", {
      expected: "Boolean",
      given: typeName(test),
    });
  }
  if (isTruthy(test)) {
    return evaluate(then!, ctx);
  }
  return otherwise ? evaluate(otherwise, ctx) : NULL_VAL;
}

/** `if` takes a condition and one or two branches. */
function checkIfArguments(name: string, count: number, least: number): void {
  if (count < least || count > least + 1) {
    throw argumentCount(name, count < least);
  }
}

function callNode(node: CallNode, ctx: EvalContext): RuntimeVal {
  const { callee } = node;
  if (callee.kind === "member") {
    return methodNode(callee, node.args, ctx);
  }
  const name = (callee as Extract<ExprNode, { kind: "ident" }>).name;
  if (name.toLowerCase() === "if") {
    checkIfArguments(name, node.args.length, 2);
    return ifFunction(name, node.args, ctx);
  }
  const fn = GLOBAL_FUNCTIONS.get(name.toLowerCase());
  if (!fn) {
    throw missingFunction(name);
  }
  const args = node.args.map((arg) => evaluate(arg, ctx));
  ctx.budget.read(...args);
  return ctx.budget.made(
    callFunction(fn, { name, receiver: undefined, args, ctx }),
  );
}

function methodNode(
  callee: Extract<ExprNode, { kind: "member" }>,
  nodes: ExprNode[],
  ctx: EvalContext,
): RuntimeVal {
  const name = callee.property;
  if (name.toLowerCase() === "if") {
    checkIfArguments(name, nodes.length, 1);
    return ifFunction(name, [callee.object, ...nodes], ctx);
  }
  const receiver = evaluate(callee.object, ctx);
  if (LAMBDAS.has(name.toLowerCase())) {
    // Written any other way, as `MAP`, a list is answered as it is.
    return LAMBDAS.has(name)
      ? ctx.budget.made(
          callLambda({ name, receiver, args: nodes, evaluate }, ctx),
        )
      : receiver;
  }
  const args = nodes.map((arg) => evaluate(arg, ctx));
  // Charged here for every function, by what it goes through and answers.
  ctx.budget.read(receiver, ...args);
  return ctx.budget.made(callMethod({ name, receiver, args }, ctx));
}
