import { t } from "@workshop/l10n";

export const propertyKinds = [
  "text",
  "list",
  "number",
  "checkbox",
  "date",
  "datetime",
  "tags",
  "aliases",
] as const;
export type PropertyKind = (typeof propertyKinds)[number];
// JSON is inferred per value and never belongs in the vault type registry.
export type DisplayPropertyKind = PropertyKind | "json";
export type PropertyTypes = Readonly<Record<string, PropertyKind>>;
/** What a property type is called, in the reader's language. */
export function propertyKindLabel(kind: DisplayPropertyKind): string {
  switch (kind) {
    case "json":
      return t("JSON");
    case "text":
      return t("Text");
    case "list":
      return t("List");
    case "number":
      return t("Number");
    case "checkbox":
      return t("Checkbox");
    case "date":
      return t("Date");
    case "datetime":
      return t("Date & time");
    case "tags":
      return t("Tags");
    case "aliases":
      return t("Aliases");
  }
}

export function propertyKind(value: unknown): value is PropertyKind {
  return (
    typeof value === "string" && propertyKinds.includes(value as PropertyKind)
  );
}

export function validPropertyName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 255 &&
    !/[\r\n\0]/.test(value)
  );
}

export function propertyTypes(value: unknown): value is PropertyTypes {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([key, kind]) =>
        validPropertyName(key) &&
        propertyKind(kind) &&
        (kind !== "tags" || key.toLowerCase() === "tags") &&
        (kind !== "aliases" || key.toLowerCase() === "aliases"),
    )
  );
}

function isMapping(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

export function isJsonProperty(value: unknown): boolean {
  return Array.isArray(value) ? value.some(isMapping) : isMapping(value);
}

export function inferPropertyKind(
  key: string,
  value: unknown,
  types: PropertyTypes = {},
): DisplayPropertyKind {
  if (isJsonProperty(value)) {
    return "json";
  }
  const normalized = key.toLowerCase();
  const reserved = reservedPropertyKind(key);
  if (reserved) {
    return reserved;
  }
  if (Object.hasOwn(types, normalized)) {
    return types[normalized]!;
  }
  if (Array.isArray(value)) {
    return "list";
  }
  if (typeof value === "boolean") {
    return "checkbox";
  }
  if (typeof value === "number") {
    return "number";
  }
  if (value instanceof Date && Number.isFinite(value.valueOf())) {
    const iso = value.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? "date" : "datetime";
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return "date";
  }
  if (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)
  ) {
    return "datetime";
  }
  return "text";
}

export function reservedPropertyKind(key: string): PropertyKind | undefined {
  const reserved: Readonly<Record<string, PropertyKind>> = {
    tags: "tags",
    aliases: "aliases",
    cssclasses: "list",
  };
  const name = key.toLowerCase();
  return Object.hasOwn(reserved, name) ? reserved[name] : undefined;
}

export function canSetPropertyType(
  key: string,
  kind: DisplayPropertyKind | null,
): boolean {
  return (
    validPropertyName(key) &&
    !reservedPropertyKind(key) &&
    kind !== "json" &&
    kind !== "tags" &&
    kind !== "aliases"
  );
}

/** YAML keys keep their spelling; the type registry separately folds case. */
export function propertyNameAvailable(
  name: string,
  keys: readonly string[],
  current?: string,
): boolean {
  return validPropertyName(name) && (name === current || !keys.includes(name));
}
