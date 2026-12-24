import { t } from "@workshop/l10n";
import type { EvalContext } from "./context";
import { parseDateInput, startOfDay } from "./dates";
import { parseDuration } from "./duration";
import { BaseError, argumentType } from "./errors";
import { functionTable } from "./functions";
import { isAddress, wikiLink } from "./property-values";
import { largest, smallest } from "./stats";
import { contentText } from "./text";
import {
  NULL_VAL,
  isText,
  list,
  num,
  str,
  typeName,
  type RuntimeVal,
} from "./values";

/** The leading number of a text, as `parseFloat` reads it. */
function toNumber(value: RuntimeVal): RuntimeVal {
  if (value.kind === "number") {
    return value;
  }
  if (value.kind === "boolean" || value.kind === "date") {
    return num(value.kind === "date" ? value.ms : Number(value.value));
  }
  if (value.kind === "duration" || value.kind === "list") {
    throw new BaseError(
      t('Unable to convert "{0}" to a number.', typeName(value)),
    );
  }
  const text = contentText(value);
  const parsed = Number.parseFloat(text);
  if (Number.isNaN(parsed)) {
    throw new BaseError(t('Unable to parse "{0}" as a number.', text));
  }
  return num(parsed);
}

const wrongType = (name: string, parameter: string, given: RuntimeVal) =>
  argumentType(name, parameter, {
    expected: "String",
    given: typeName(given),
  });

function toLink(path: RuntimeVal, display: RuntimeVal | undefined): RuntimeVal {
  const shown = display && display.kind !== "null" ? { display } : {};
  if (path.kind === "file" || path.kind === "this") {
    return { kind: "link", target: path.entry.path, ...shown };
  }
  if (path.kind === "link" || path.kind === "url") {
    return { ...path, ...shown };
  }
  const text = contentText(path);
  if (text.startsWith("[[") && text.endsWith("]]")) {
    return wikiLink(text.slice(2, -2));
  }
  return isAddress(text)
    ? { kind: "url", url: text, ...shown }
    : { kind: "link", target: text, ...shown };
}

function toFile(path: RuntimeVal, ctx: EvalContext): RuntimeVal {
  if (path.kind === "file" || path.kind === "this") {
    return { kind: "file", entry: path.entry };
  }
  const entry = ctx.resolveLink(contentText(path));
  return entry ? { kind: "file", entry } : NULL_VAL;
}

/**
 * A picture of a file or a link, or of a text: an address where it holds a
 * colon, else a vault path.
 */
function toImage(source: RuntimeVal, ctx: EvalContext): RuntimeVal {
  if (source.kind === "image") {
    return source;
  }
  if (source.kind === "file" || source.kind === "this") {
    return { kind: "image", src: source.entry.path, inVault: true };
  }
  const src = contentText(source);
  if (source.kind !== "link") {
    return { kind: "image", src };
  }
  const path =
    ctx.resolveLink(src)?.path ??
    (/\.(?!md$)[a-z\d]+$/i.test(src) ? src : undefined);
  return path === undefined
    ? NULL_VAL
    : { kind: "image", src: path, inVault: true };
}

const extreme = (of: (values: number[]) => number) => ({
  rest: ["values", "number"] as const,
  run: (_: undefined, args: RuntimeVal[]) => {
    const values = args.flatMap((a) => (a.kind === "number" ? [a.value] : []));
    return values.length === 0 ? NULL_VAL : num(of(values));
  },
});

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** `if` is not here: it evaluates only the branch it takes. */
export const GLOBAL_FUNCTIONS = functionTable<undefined>({
  now: {
    run: (_, _args, ctx) => ({
      kind: "date",
      ms: ctx.nowMs,
      dateOnly: false,
    }),
  },
  today: { run: (_, _args, ctx) => startOfDay(ctx.nowMs) },
  date: {
    params: [["input", "any"]],
    run: (_, [input]) => {
      if (input!.kind === "date" || input!.kind === "null") {
        return input!;
      }
      if (!isText(input!)) {
        throw wrongType("date", "input", input!);
      }
      return parseDateInput(contentText(input!)) ?? NULL_VAL;
    },
  },
  duration: {
    params: [["value", "string"]],
    run: (_, [value]) => {
      const parsed = parseDuration(contentText(value!));
      return parsed ? { kind: "duration", ...parsed } : NULL_VAL;
    },
  },
  number: {
    params: [["input", "any"]],
    run: (_, [input]) => (input!.kind === "null" ? NULL_VAL : toNumber(input!)),
  },
  min: extreme(smallest),
  max: extreme(largest),
  random: { run: () => num(Math.random()) },
  list: {
    params: [["element", "any"]],
    run: (_, [element]) =>
      element!.kind === "list" || element!.kind === "null"
        ? element!
        : list([element!]),
  },
  link: {
    params: [
      ["path", "target"],
      ["display", "any"],
    ],
    required: 1,
    run: (_, [path, display]) => toLink(path!, display),
  },
  file: {
    params: [["path", "any"]],
    run: (_, [path], ctx) =>
      path!.kind === "null" ? NULL_VAL : toFile(path!, ctx),
  },
  image: {
    params: [["path", "any"]],
    run: (_, [path], ctx) =>
      path!.kind === "null" ? NULL_VAL : toImage(path!, ctx),
  },
  icon: {
    params: [["name", "string"]],
    run: (_, [name]) => ({ kind: "icon", name: contentText(name!) }),
  },
  html: {
    params: [["html", "string"]],
    run: (_, [html]) => ({ kind: "html", html: contentText(html!) }),
  },
  escapeHTML: {
    params: [["html", "string"]],
    run: (_, [html]) => str(escapeHtml(contentText(html!))),
  },
});
