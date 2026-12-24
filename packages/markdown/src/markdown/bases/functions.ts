import type { EvalContext } from "./context";
import { argumentCount, argumentType } from "./errors";
import { NULL_VAL, isText, typeName, type RuntimeVal } from "./values";

/** What a parameter takes. `string` takes links, URLs and tags too. */
export type ParamType =
  | "any"
  | "string"
  | "number"
  | "boolean"
  | "date"
  | "pattern"
  | "file"
  /** A text or a file. */
  | "target";

type Param = readonly [name: string, type: ParamType];

export interface BaseFunction<Receiver> {
  params?: readonly Param[];
  /** How many of `params` a call must give; all of them unless said. */
  required?: number;
  /** Any number of further arguments. */
  rest?: Param;
  run(receiver: Receiver, args: RuntimeVal[], ctx: EvalContext): RuntimeVal;
}

export type FunctionTable<Receiver> = ReadonlyMap<
  string,
  BaseFunction<Receiver>
>;

/** A table looked up by name whatever its case. */
export function functionTable<Receiver>(
  functions: Record<string, BaseFunction<Receiver>>,
): FunctionTable<Receiver> {
  return new Map(
    Object.entries(functions).map(([name, fn]) => [name.toLowerCase(), fn]),
  );
}

function isFile(val: RuntimeVal): boolean {
  return val.kind === "file" || val.kind === "this";
}

const ACCEPTS: Record<ParamType, (val: RuntimeVal) => boolean> = {
  any: () => true,
  string: isText,
  number: (val) => val.kind === "number",
  boolean: (val) => val.kind === "boolean",
  date: (val) => val.kind === "date",
  pattern: (val) => isText(val) || val.kind === "regexp",
  file: isFile,
  target: (val) => isText(val) || isFile(val),
};

const EXPECTED: Record<ParamType, string> = {
  any: "Any",
  string: "String",
  number: "Number",
  boolean: "Boolean",
  date: "Date",
  pattern: "String",
  file: "File",
  target: "String",
};

/**
 * `args` as the function takes them: an empty optional one is left out, and
 * undefined says an empty required one empties the whole call.
 */
function checkArguments<Receiver>(
  name: string,
  fn: BaseFunction<Receiver>,
  args: RuntimeVal[],
): RuntimeVal[] | undefined {
  const params = fn.params ?? [];
  const required = fn.required ?? params.length;
  if (args.length < required) {
    throw argumentCount(name, true);
  }
  if (args.length > params.length && !fn.rest) {
    throw argumentCount(name, false);
  }
  const given: RuntimeVal[] = [];
  for (const [index, arg] of args.entries()) {
    const [parameter, type] = params[index] ?? fn.rest!;
    if (type !== "any" && arg.kind === "null") {
      if (index < required || index >= params.length) {
        return undefined;
      }
      break;
    }
    if (!ACCEPTS[type](arg)) {
      throw argumentType(name, parameter, {
        expected: EXPECTED[type],
        given: typeName(arg),
      });
    }
    given.push(arg);
  }
  return given;
}

export interface Call<Receiver> {
  /** The name as the formula writes it, which messages use. */
  name: string;
  receiver: Receiver;
  args: RuntimeVal[];
  ctx: EvalContext;
}

export function callFunction<Receiver>(
  fn: BaseFunction<Receiver>,
  { name, receiver, args, ctx }: Call<Receiver>,
): RuntimeVal {
  const given = checkArguments(name, fn, args);
  return given ? fn.run(receiver, given, ctx) : NULL_VAL;
}
