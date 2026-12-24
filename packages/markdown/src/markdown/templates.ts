/**
 * Template expansion for Templates and new notes. Pure: no DOM, VS Code or
 * Node APIs.
 */
import { formatMoment, localFields } from "./moment-format";
import { expandWithProperties } from "./template-header";

export const DEFAULT_DATE_FORMAT = "YYYY-MM-DD";
const DEFAULT_TIME_FORMAT = "HH:mm";

export interface TemplateContext {
  /** The destination note's basename, without `.md`. */
  readonly title: string;
  readonly now: Date;
  /** Format of `{{date}}`; empty or absent means `YYYY-MM-DD`. */
  readonly dateFormat?: string;
  /** Format of `{{time}}`; empty or absent means `HH:mm`. */
  readonly timeFormat?: string;
}

/** Variable names are matched without case, as Obsidian matches them. */
const TOKEN = /\{\{(?:(date|time)(?::([^{}\n]+))?|(title))\}\}/gi;

/**
 * Replaces `{{title}}`, `{{date}}`, `{{time}}`, `{{date:FORMAT}}` and
 * `{{time:FORMAT}}`, in any case (`{{Title}}`, `{{DATE:YYYY}}`). Anything
 * else in braces is left as written. `unsupported` lists the Moment tokens of
 * the formats that were written as they are because VSCodian cannot format
 * them (`z`, `YYYYYY`).
 */
export function expandTemplateWithReport(
  text: string,
  context: TemplateContext,
): { text: string; unsupported: string[] } {
  const unsupported = new Set<string>();
  const expand = (part: string) =>
    part.replace(
      TOKEN,
      (_match, kind: string | undefined, format: string | undefined) => {
        if (!kind) {
          return context.title;
        }
        const formatted = currentDateTime(
          kind.toLowerCase() === "date" ? "date" : "time",
          context,
          format,
        );
        formatted.unsupported.forEach((token) => unsupported.add(token));
        return formatted.text;
      },
    );
  const expanded = expandWithProperties(text, TOKEN, expand);
  return { text: expanded, unsupported: [...unsupported] };
}

/**
 * The date or the time of `context.now` in `format`, else the configured
 * format, else `YYYY-MM-DD` or `HH:mm`: what `{{date}}` and `{{time}}`
 * write, and Insert Current Date and Insert Current Time. `unsupported`
 * lists the tokens written as they are.
 */
export function currentDateTime(
  kind: "date" | "time",
  context: Omit<TemplateContext, "title">,
  format?: string,
): { text: string; unsupported: string[] } {
  const configured =
    kind === "date"
      ? context.dateFormat || DEFAULT_DATE_FORMAT
      : context.timeFormat || DEFAULT_TIME_FORMAT;
  return formatMoment(localFields(context.now), format ?? configured);
}

/** Where a new note's placeholder may start; what follows the word decides. */
const PLACEHOLDER_START = /\{\{(date|time)/gi;

/**
 * The end of the placeholder whose word ends at `at`, and its format: `}}`
 * follows at once, or `:`, a format on the same line and the first `}}`.
 */
function placeholderEnd(
  text: string,
  at: number,
): { end: number; format: string } | undefined {
  if (text.startsWith("}}", at)) {
    return { end: at + 2, format: "" };
  }
  const close = text[at] === ":" ? text.indexOf("}}", at + 1) : -1;
  const format = text.slice(at + 1, close);
  return close < 0 || /[\r\n]/.test(format)
    ? undefined
    : { end: close + 2, format };
}

/**
 * A new note's text from its template, as Obsidian 1.16 writes it: only
 * `{{date}}` and `{{time}}` are filled in, with the default formats whatever
 * the Templates settings say, written in `language`. `{{title}}`, the
 * properties block and everything else stay byte for byte.
 */
export function newNoteText(
  template: string,
  now: Date,
  language: string,
): string {
  const fields = { ...localFields(now), language };
  let text = "";
  let copied = 0;
  for (const start of template.matchAll(PLACEHOLDER_START)) {
    const found = placeholderEnd(template, start.index + start[0].length);
    // A start inside the last placeholder's format is part of that format.
    if (!found || start.index < copied) {
      continue;
    }
    const fallback =
      start[1]!.toLowerCase() === "date"
        ? DEFAULT_DATE_FORMAT
        : DEFAULT_TIME_FORMAT;
    const value = formatMoment(fields, found.format || fallback).text;
    text += template.slice(copied, start.index) + value;
    copied = found.end;
  }
  return text + template.slice(copied);
}

/** Formats local wall-clock time with a Moment.js pattern. */
export function formatLocalDate(date: Date, pattern: string): string {
  return formatMoment(localFields(date), pattern).text;
}
