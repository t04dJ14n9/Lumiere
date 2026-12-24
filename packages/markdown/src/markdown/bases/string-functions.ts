import { t } from "@workshop/l10n";
import type { Budget } from "./budget";
import { BaseError } from "./errors";
import { functionTable } from "./functions";
import { contentText } from "./text";
import { bool, list, str, type RuntimeVal } from "./values";

const has = (text: string, needle: string) =>
  text.toLowerCase().includes(needle.toLowerCase());

const texts = (args: RuntimeVal[]) => args.map(contentText);

/** A count or position: the number an optional argument gives. */
const numberArg = (arg: RuntimeVal | undefined): number | undefined =>
  arg?.kind === "number" ? arg.value : undefined;

/** Words are what spaces part; the rest of each is lower-cased. */
const title = (text: string) =>
  text
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");

function repeat(text: string, count: number, budget: Budget): RuntimeVal {
  if (count < 0 || count === Number.POSITIVE_INFINITY) {
    throw new BaseError(t("Invalid count value: {0}", count));
  }
  const times = Math.trunc(count) || 0;
  budget.allow(text.length * times);
  return str(text.repeat(times));
}

/** Refuses a replacement that would grow too long, before it is made. */
function allowReplacement(
  text: string,
  { regex, to }: { regex: RegExp; to: string },
  budget: Budget,
): void {
  // Each `$` may copy a group, and `` $` `` and `$'` any part of the text.
  const copies = to.split("$").length - 1;
  const copiesText = /\$[`']/.test(to);
  let length = text.length;
  budget.allow(length);
  text.replace(regex, (...found: unknown[]) => {
    const offset = found.findIndex((part) => typeof part === "number");
    const longest = copiesText
      ? text.length
      : Math.max(
          ...found.slice(0, offset).map((part) => String(part ?? "").length),
        );
    length += to.length + copies * longest;
    budget.allow(length);
    return "";
  });
}

function replace(
  text: string,
  [search, replacement]: RuntimeVal[],
  budget: Budget,
): RuntimeVal {
  const to = contentText(replacement!);
  // A text is sought everywhere; an expression says so itself, with `g`.
  const sought =
    search!.kind === "regexp" ? search!.regex : contentText(search!);
  if (sought === "") {
    return str(text);
  }
  if (typeof sought !== "string") {
    // Counted first: its replacement may hold `$` codes, which only the
    // engine expands.
    allowReplacement(text, { regex: sought, to }, budget);
    return str(text.replace(sought, to));
  }
  let length = text.length;
  // As a function, so that a `$` in the replacement stays one.
  return str(
    text.replaceAll(sought, () => {
      length += to.length - sought.length;
      budget.allow(length);
      return to;
    }),
  );
}

function split(
  text: string,
  [separator, count]: RuntimeVal[],
  budget: Budget,
): RuntimeVal {
  const by =
    separator!.kind === "regexp" ? separator!.regex : contentText(separator!);
  const parts = text.split(by);
  const limit = numberArg(count);
  const kept = limit === undefined ? parts : parts.slice(0, limit);
  budget.allow(kept.length);
  return list(kept.map(str));
}

export const STRING_FUNCTIONS = functionTable<string>({
  contains: {
    params: [["value", "string"]],
    run: (text, [value]) => {
      const needle = contentText(value!);
      return bool(needle !== "" && has(text, needle));
    },
  },
  containsAll: {
    rest: ["values", "string"],
    run: (text, args) => bool(texts(args).every((needle) => has(text, needle))),
  },
  containsAny: {
    rest: ["values", "string"],
    run: (text, args) => bool(texts(args).some((needle) => has(text, needle))),
  },
  startsWith: {
    params: [["query", "string"]],
    run: (text, [query]) => bool(text.startsWith(contentText(query!))),
  },
  endsWith: {
    params: [["query", "string"]],
    run: (text, [query]) => bool(text.endsWith(contentText(query!))),
  },
  isEmpty: { run: (text) => bool(text.length === 0) },
  lower: { run: (text) => str(text.toLowerCase()) },
  title: { run: (text) => str(title(text)) },
  trim: { run: (text) => str(text.trim()) },
  // By UTF-16 unit, as Obsidian does: an emoji comes apart.
  reverse: { run: (text) => str(text.split("").reverse().join("")) },
  slice: {
    params: [
      ["start", "number"],
      ["end", "number"],
    ],
    required: 1,
    run: (text, [start, end]) =>
      str(text.slice(numberArg(start), numberArg(end))),
  },
  repeat: {
    params: [["count", "number"]],
    run: (text, [count], ctx) => repeat(text, numberArg(count)!, ctx.budget),
  },
  replace: {
    params: [
      ["pattern", "pattern"],
      ["replacement", "string"],
    ],
    run: (text, args, ctx) => replace(text, args, ctx.budget),
  },
  split: {
    params: [
      ["separator", "pattern"],
      ["n", "number"],
    ],
    required: 1,
    run: (text, args, ctx) => split(text, args, ctx.budget),
  },
});

export const REGEXP_FUNCTIONS = functionTable<RegExp>({
  matches: {
    params: [["value", "string"]],
    run: (regex, [value]) => {
      // A `g` or `y` expression would otherwise start where it last stopped.
      regex.lastIndex = 0;
      return bool(regex.test(contentText(value!)));
    },
  },
});
