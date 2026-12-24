import type { EvalContext } from "./context";
import { DATE_FUNCTIONS } from "./date-functions";
import { missingFunction } from "./errors";
import { FILE_FUNCTIONS } from "./file-functions";
import { callFunction, functionTable, type FunctionTable } from "./functions";
import { LIST_FUNCTIONS, tagMatches } from "./list-functions";
import { NUMBER_FUNCTIONS } from "./number-functions";
import { OBJECT_FUNCTIONS } from "./object-functions";
import { REGEXP_FUNCTIONS, STRING_FUNCTIONS } from "./string-functions";
import { contentText, toText } from "./text";
import {
  NULL_VAL,
  bool,
  isText,
  isTruthy,
  str,
  typeName,
  type FileVal,
  type LinkVal,
  type RuntimeVal,
} from "./values";

/** The names `isType` knows a value by. */
function isType(value: RuntimeVal, name: string): boolean {
  const type = name.toLowerCase();
  if (type === "any") {
    return true;
  }
  if (type === "string") {
    // Links, URLs, tags, images, icons and HTML are texts too.
    return isText(value);
  }
  if (type === "file") {
    return value.kind === "file" || value.kind === "this";
  }
  return value.kind === type;
}

const ANY_FUNCTIONS = functionTable<RuntimeVal>({
  toString: { run: (value: RuntimeVal) => str(toText(value)) },
  isTruthy: { run: (value) => bool(isTruthy(value)) },
  isType: {
    params: [["type", "string"]],
    run: (value, [name]) => bool(isType(value, contentText(name!))),
  },
});

const TAG_FUNCTIONS = functionTable<string>({
  matches: {
    params: [["value", "string"]],
    run: (tag, [value]) => bool(tagMatches(tag, contentText(value!))),
  },
});

const LINK_FUNCTIONS = functionTable<LinkVal>({
  asFile: {
    run: (link, _args, ctx) => {
      const entry = ctx.resolveLink(link.target);
      return entry ? { kind: "file", entry } : NULL_VAL;
    },
  },
  // Whether it points at the file, looked up from the vault's root.
  linksTo: {
    params: [["file", "file"]],
    run: (link, [file], ctx) =>
      bool(
        !link.target.includes("#") &&
          ctx.resolveLink(link.target, "")?.path ===
            (file as FileVal).entry.path,
      ),
  },
});

interface Method {
  name: string;
  receiver: RuntimeVal;
  args: RuntimeVal[];
}

function attempt<Receiver>(
  table: FunctionTable<Receiver>,
  method: Method,
  as: { receiver: Receiver; ctx: EvalContext },
): RuntimeVal | undefined {
  const fn = table.get(method.name.toLowerCase());
  return (
    fn &&
    callFunction(fn, {
      name: method.name,
      receiver: as.receiver,
      args: method.args,
      ctx: as.ctx,
    })
  );
}

/** The function of the receiver's own type, or undefined where it has none. */
function ownMethod(method: Method, ctx: EvalContext): RuntimeVal | undefined {
  const { receiver } = method;
  switch (receiver.kind) {
    case "number":
      return attempt(NUMBER_FUNCTIONS, method, {
        receiver: receiver.value,
        ctx,
      });
    case "date":
      return attempt(DATE_FUNCTIONS, method, { receiver, ctx });
    case "list":
      return attempt(LIST_FUNCTIONS, method, { receiver, ctx });
    case "object":
      return attempt(OBJECT_FUNCTIONS, method, {
        receiver: receiver.fields,
        ctx,
      });
    case "file":
    case "this":
      return attempt(FILE_FUNCTIONS, method, { receiver: receiver.entry, ctx });
    case "regexp":
      return attempt(REGEXP_FUNCTIONS, method, {
        receiver: receiver.regex,
        ctx,
      });
    default:
      return textMethod(method, ctx);
  }
}

/** Links and tags have their own, and every String function on their text. */
function textMethod(method: Method, ctx: EvalContext): RuntimeVal | undefined {
  const { receiver } = method;
  if (!isText(receiver)) {
    return undefined;
  }
  const own =
    (receiver.kind === "link"
      ? attempt(LINK_FUNCTIONS, method, { receiver, ctx })
      : undefined) ??
    (receiver.kind === "tag"
      ? attempt(TAG_FUNCTIONS, method, { receiver: receiver.value, ctx })
      : undefined);
  return (
    own ??
    attempt(STRING_FUNCTIONS, method, {
      receiver: contentText(receiver),
      ctx,
    })
  );
}

/** What an empty value answers: nearly every function, with nothing. */
function emptyMethod(name: string): RuntimeVal {
  switch (name.toLowerCase()) {
    case "isempty":
      return bool(true);
    case "istruthy":
      return bool(false);
    case "tostring":
      return str("null");
    default:
      return NULL_VAL;
  }
}

export function callMethod(method: Method, ctx: EvalContext): RuntimeVal {
  const { name, receiver, args } = method;
  if (receiver.kind === "null") {
    const [type] = args;
    return name.toLowerCase() === "istype" && type
      ? bool(contentText(type).toLowerCase() === "null")
      : emptyMethod(name);
  }
  const result =
    ownMethod(method, ctx) ?? attempt(ANY_FUNCTIONS, method, { receiver, ctx });
  if (!result) {
    throw missingFunction(name, typeName(receiver));
  }
  return result;
}
