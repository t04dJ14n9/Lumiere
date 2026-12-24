import type { BaseNoteEntry } from "./types";

/** A duration's calendar parts, applied to a date in this order. */
export interface Duration {
  /** Years and months. */
  months: number;
  /** Weeks and days. */
  days: number;
  ms: number;
  /** The date it moves gains a time, as with hours, minutes or seconds. */
  timed: boolean;
  /** `ms` is time that passed between two dates, not hours on the clock. */
  elapsed?: true;
}

export type RuntimeVal =
  | { kind: "null" }
  | { kind: "boolean"; value: boolean }
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  /** `ms` is NaN for a date that cannot be, `2025-13-01`. */
  | { kind: "date"; ms: number; dateOnly: boolean; relativeTo?: number }
  | ({ kind: "duration" } & Duration)
  | { kind: "link"; target: string; display?: RuntimeVal }
  | { kind: "url"; url: string; display?: RuntimeVal }
  | { kind: "tag"; value: string }
  /** `tags` lists match their items as `file.hasTag` does. */
  | { kind: "list"; items: RuntimeVal[]; tags?: true }
  | { kind: "object"; fields: ReadonlyMap<string, RuntimeVal> }
  | { kind: "file"; entry: BaseNoteEntry }
  /** `this`: a file that no File value equals. */
  | { kind: "this"; entry: BaseNoteEntry }
  | { kind: "regexp"; regex: RegExp }
  /** A vault path, or an address when it holds a colon. */
  | { kind: "image"; src: string; inVault?: true }
  | { kind: "icon"; name: string }
  | { kind: "html"; html: string }
  /** What a formula that failed reads as. */
  | { kind: "error"; message: string; syntax?: true };

export type DateVal = Extract<RuntimeVal, { kind: "date" }>;
export type LinkVal = Extract<RuntimeVal, { kind: "link" }>;
export type FileVal = Extract<RuntimeVal, { kind: "file" | "this" }>;

export const NULL_VAL: RuntimeVal = { kind: "null" };

export const str = (value: string): RuntimeVal => ({ kind: "string", value });
export const num = (value: number): RuntimeVal => ({ kind: "number", value });
export const bool = (value: boolean): RuntimeVal => ({
  kind: "boolean",
  value,
});
export const list = (items: RuntimeVal[]): RuntimeVal => ({
  kind: "list",
  items,
});

const TYPE_NAMES: Record<RuntimeVal["kind"], string> = {
  null: "Null",
  boolean: "Boolean",
  number: "Number",
  string: "String",
  date: "Date",
  duration: "Duration",
  link: "Link",
  url: "String",
  tag: "String",
  list: "List",
  object: "Object",
  file: "File",
  this: "File",
  regexp: "RegExp",
  image: "String",
  icon: "String",
  html: "String",
  error: "Error",
};

/** The type's name in an error message. */
export function typeName(val: RuntimeVal): string {
  return TYPE_NAMES[val.kind];
}

/** Whether `val` is a text, or one of the kinds that also are. */
export function isText(val: RuntimeVal): boolean {
  return TYPE_NAMES[val.kind] === "String" || val.kind === "link";
}

export function isTruthy(val: RuntimeVal): boolean {
  switch (val.kind) {
    case "null":
    case "error":
      return false;
    case "boolean":
      return val.value;
    case "number":
      return val.value !== 0 && !Number.isNaN(val.value);
    case "duration":
      return val.months !== 0 || val.days !== 0 || val.ms !== 0;
    case "string":
      return val.value.length > 0;
    case "list":
      return val.items.length > 0;
    case "object":
      return val.fields.size > 0;
    default:
      return true;
  }
}
