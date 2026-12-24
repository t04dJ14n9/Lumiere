import type { EvalContext } from "./context";
import type { ExprNode } from "./ast";
import { argumentCount, missingFunction } from "./errors";
import { isTruthy, list, num, str, typeName, type RuntimeVal } from "./values";

/** The functions whose arguments are expressions, evaluated per item. */
export const LAMBDAS: ReadonlySet<string> = new Set([
  "map",
  "filter",
  "reduce",
]);

export interface LambdaCall {
  name: string;
  receiver: RuntimeVal;
  args: ExprNode[];
  evaluate(node: ExprNode, ctx: EvalContext): RuntimeVal;
}

interface Entry {
  value: RuntimeVal;
  /** An object's key; a list's items have none. */
  key?: string;
  locals: [string, RuntimeVal][];
}

/** A list's items, or an object's values, with the names each one has. */
function entriesOf(name: string, receiver: RuntimeVal): Entry[] {
  if (receiver.kind === "list") {
    return receiver.items.map((value, index) => ({
      value,
      locals: [
        ["value", value],
        ["index", num(index)],
      ],
    }));
  }
  if (receiver.kind === "object" && name !== "reduce") {
    return [...receiver.fields].map(([key, value]) => ({
      value,
      key,
      locals: [
        ["value", value],
        ["key", str(key)],
      ],
    }));
  }
  throw missingFunction(name, typeName(receiver));
}

/** The items the condition holds for, as a list or an object again. */
function kept(receiver: RuntimeVal, entries: Entry[]): RuntimeVal {
  return receiver.kind === "object"
    ? {
        kind: "object",
        fields: new Map(entries.map((entry) => [entry.key!, entry.value])),
      }
    : list(entries.map((entry) => entry.value));
}

export function callLambda(call: LambdaCall, ctx: EvalContext): RuntimeVal {
  const { name, receiver, args, evaluate } = call;
  const count = name === "reduce" ? 2 : 1;
  if (receiver.kind === "null") {
    return receiver;
  }
  const entries = entriesOf(name, receiver);
  if (args.length !== count) {
    throw argumentCount(name, args.length < count);
  }
  const inner = (locals: [string, RuntimeVal][]): RuntimeVal => {
    ctx.budget.spend();
    return evaluate(args[0]!, {
      ...ctx,
      locals: new Map([...(ctx.locals ?? []), ...locals]),
    });
  };
  if (name === "reduce") {
    return entries.reduce(
      (acc, entry) => inner([...entry.locals, ["acc", acc]]),
      evaluate(args[1]!, ctx),
    );
  }
  if (name === "map") {
    ctx.budget.allow(entries.length);
    let size = 0;
    return ctx.budget.built(
      list(
        entries.map((entry) => {
          const result = inner(entry.locals);
          // As the list grows: each item of a long one may be long too.
          size = ctx.budget.grow(size, result);
          return result;
        }),
      ),
    );
  }
  return kept(
    receiver,
    entries.filter((entry) => isTruthy(inner(entry.locals))),
  );
}
