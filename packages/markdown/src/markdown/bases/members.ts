import { t } from "@workshop/l10n";
import type { EvalContext } from "./context";
import { dateField } from "./dates";
import { durationField } from "./duration";
import { BaseError, missingField } from "./errors";
import { readFileField } from "./file-fields";
import {
  propertiesObject,
  propertyKey,
  readNoteProperty,
} from "./property-values";
import { contentText } from "./text";
import {
  NULL_VAL,
  isText,
  num,
  str,
  typeName,
  type RuntimeVal,
} from "./values";

function fileMember(
  value: Extract<RuntimeVal, { kind: "file" }>,
  name: string,
): RuntimeVal {
  const field = readFileField(value.entry, name);
  if (!field) {
    throw missingField(name, "File");
  }
  return field;
}

/** `this.price` is a property of its note; `this.file` the file itself. */
function thisMember(
  value: Extract<RuntimeVal, { kind: "this" }>,
  name: string,
): RuntimeVal {
  const lower = name.toLowerCase();
  if (lower === "file") {
    return { kind: "file", entry: value.entry };
  }
  if (lower === "note") {
    return propertiesObject(value.entry);
  }
  return readNoteProperty(value.entry, name);
}

/** The field a date or a duration has for `name`, or undefined. */
function computedField(
  value: RuntimeVal,
  name: string,
  ctx: EvalContext,
): RuntimeVal | undefined {
  if (value.kind === "date") {
    return dateField(value.ms, name);
  }
  if (value.kind === "duration") {
    const length = durationField(value, name, ctx.nowMs);
    return length === undefined ? undefined : num(length);
  }
  if (name.toLowerCase() === "length") {
    if (value.kind === "list") {
      return num(value.items.length);
    }
    if (isText(value)) {
      return num(contentText(value).length);
    }
  }
  return undefined;
}

/** `value.name`; anything asked of an empty value is empty. */
export function member(
  value: RuntimeVal,
  name: string,
  ctx: EvalContext,
): RuntimeVal {
  switch (value.kind) {
    case "null":
      return value;
    case "file":
      return fileMember(value, name);
    case "this":
      return thisMember(value, name);
    case "object": {
      const key = propertyKey(value.fields.keys(), name);
      return key === undefined ? NULL_VAL : value.fields.get(key)!;
    }
    default: {
      const field = computedField(value, name, ctx);
      if (!field) {
        throw missingField(name, typeName(value));
      }
      return field;
    }
  }
}

/** A list from either end; a fraction, or past an end, is empty. */
function listItem(items: RuntimeVal[], at: RuntimeVal): RuntimeVal {
  if (at.kind === "null") {
    return at;
  }
  if (at.kind !== "number") {
    throw new BaseError(
      t("Array index must be an integer. Got {0}", typeName(at)),
    );
  }
  const index = at.value < 0 ? items.length + at.value : at.value;
  return items[index] ?? NULL_VAL;
}

/** `value[at]`. */
export function item(
  value: RuntimeVal,
  at: RuntimeVal,
  ctx: EvalContext,
): RuntimeVal {
  if (value.kind === "null") {
    return value;
  }
  if (value.kind === "list") {
    return listItem(value.items, at);
  }
  if (isText(value) && at.kind === "number") {
    return str(contentText(value)[at.value] ?? "");
  }
  return at.kind === "null" ? at : member(value, contentText(at), ctx);
}
