import { loadYaml } from "../properties/load-yaml";
import type {
  BaseDefinition,
  BaseFilter,
  BasePropertyConfig,
  BaseSortRule,
  BaseViewConfig,
} from "./types";
import { t } from "@workshop/l10n";

/** Normalize a property identifier to `file.*`, `formula.*`, or `note.*`. */
export function normalizePropertyId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "file.name";
  }
  if (trimmed === "file") {
    return "file.file";
  }
  if (/^file\./i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (trimmed.startsWith("note.") || trimmed.startsWith("formula.")) {
    return trimmed;
  }
  return `note.${trimmed}`;
}

export function stripPropertyPrefix(propId: string): string {
  const dot = propId.indexOf(".");
  return dot >= 0 ? propId.slice(dot + 1) : propId;
}

/** Obsidian's column header for a file field. */
function fileHeader(field: string): string | undefined {
  const headers: Record<string, string> = {
    file: t("file"),
    name: t("file name"),
    basename: t("file base name"),
    fullname: t("file full name"),
    path: t("file path"),
    folder: t("folder"),
    ext: t("file extension"),
    ctime: t("created time"),
    mtime: t("modified time"),
    size: t("file size"),
    links: t("file links"),
    backlinks: t("file backlinks"),
    embeds: t("file embeds"),
    tags: t("file tags"),
  };
  return Object.hasOwn(headers, field) ? headers[field] : undefined;
}

export function resolveDisplayName(
  propId: string,
  properties: Record<string, BasePropertyConfig>,
): string {
  const normalized = normalizePropertyId(propId);
  const bare = stripPropertyPrefix(normalized);
  const configured = properties[normalized]?.displayName;
  if (configured !== undefined) {
    return configured;
  }
  return (normalized.startsWith("file.") && fileHeader(bare)) || bare;
}

type Mapping = Record<string, unknown>;

const isMapping = (raw: unknown): raw is Mapping =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw);

/**
 * A `filters` value, or one statement of a group: a text, or a group. An
 * empty text in a group is a statement that is false.
 */
export function parseFilter(raw: unknown): BaseFilter {
  if (typeof raw === "string") {
    return { kind: "expr", expr: raw.trim() };
  }
  if (!isMapping(raw)) {
    throw new Error(t('"filters" must be a string or an object'));
  }
  const [kind, ...others] = Object.keys(raw);
  if (
    others.length > 0 ||
    (kind !== "and" && kind !== "or" && kind !== "not")
  ) {
    throw new Error(
      t('"filters" may only have one of an "and", "or", or "not" keys.'),
    );
  }
  const items = raw[kind];
  if (!Array.isArray(items)) {
    throw new Error(t('"{0}" filter must be an array', kind));
  }
  return { kind, items: items.map(parseFilter) };
}

/** `filters` of a base or a view: none, or an empty text, filters nothing. */
function parseFilters(raw: unknown): BaseFilter | undefined {
  return raw === undefined || raw === null || raw === ""
    ? undefined
    : parseFilter(raw);
}

/** The mapping under `key`, empty when there is none. */
function mapping(record: Mapping, key: string): Mapping {
  const raw = record[key] ?? {};
  if (!isMapping(raw)) {
    throw new Error(t('"{0}" must be an object', key));
  }
  return raw;
}

function list(record: Mapping, key: string): unknown[] {
  const raw = record[key] ?? [];
  if (!Array.isArray(raw)) {
    throw new Error(t('"{0}" must be an array', key));
  }
  return raw;
}

function parseFormulas(record: Mapping): Record<string, string> {
  return Object.fromEntries(
    Object.entries(mapping(record, "formulas")).map(([name, source]) => {
      if (typeof source !== "string") {
        throw new Error(
          t(
            "Formula values must be strings. Value for property {0} is not.",
            name,
          ),
        );
      }
      return [name, source];
    }),
  );
}

function parseSummaryNames(record: Mapping): Record<string, string> {
  return Object.fromEntries(
    Object.entries(mapping(record, "summaries")).map(([key, value]) => [
      key,
      String(value),
    ]),
  );
}

function parseProperties(record: Mapping): Record<string, BasePropertyConfig> {
  return Object.fromEntries(
    Object.entries(mapping(record, "properties")).map(([key, value]) => {
      if (value !== null && !isMapping(value)) {
        throw new Error(t("Invalid properties configuration."));
      }
      const name = value?.displayName;
      return [
        normalizePropertyId(key),
        typeof name === "string" ? { displayName: name } : {},
      ];
    }),
  );
}

function parseSortRule(raw: unknown): BaseSortRule | undefined {
  if (!isMapping(raw)) {
    return undefined;
  }
  const { property, direction } = raw;
  if (typeof property !== "string" || !property.trim()) {
    return undefined;
  }
  return {
    property: normalizePropertyId(property),
    direction:
      typeof direction === "string" && direction.toUpperCase() === "DESC"
        ? "DESC"
        : "ASC",
  };
}

/** The columns a view lists; with none, the file name alone. */
function parseOrder(view: Mapping): string[] {
  const order = list(view, "order")
    .filter((item): item is string => typeof item === "string")
    .map(normalizePropertyId);
  return order.length > 0 ? order : ["file.name"];
}

/** The view's `type` and `name`, both of which it must have. */
function viewIdentity(raw: unknown, index: number) {
  if (!isMapping(raw)) {
    throw new Error(
      t(
        '"view" items must be a YAML object, however item {0} is not',
        index + 1,
      ),
    );
  }
  const { name, type } = raw;
  if (typeof name !== "string" || !name.trim()) {
    throw new Error(t('Missing or invalid "name" in view {0}', index + 1));
  }
  if (typeof type !== "string" || !type.trim()) {
    throw new Error(t('"type" is required in view "{0}"', name.trim()));
  }
  return { view: raw, name: name.trim(), type: type.trim().toLowerCase() };
}

function viewFilters(view: Mapping, name: string): BaseFilter | undefined {
  try {
    return parseFilters(view.filters);
  } catch (error) {
    throw new Error(
      t(
        'Unable to parse filters in view "{0}": {1}',
        name,
        (error as Error).message,
      ),
      { cause: error },
    );
  }
}

function parseView(raw: unknown, index: number): BaseViewConfig {
  const { view, name, type } = viewIdentity(raw, index);
  const filters = viewFilters(view, name);
  const groupBy = parseSortRule(view.groupBy);
  const { limit } = view;
  return {
    type,
    name,
    order: parseOrder(view),
    sort: list(view, "sort").flatMap((rule) => parseSortRule(rule) ?? []),
    summaries: Object.fromEntries(
      Object.entries(parseSummaryNames(view)).map(([property, summary]) => [
        normalizePropertyId(property),
        summary,
      ]),
    ),
    ...(filters ? { filters } : {}),
    ...(groupBy ? { groupBy } : {}),
    ...(typeof limit === "number" && limit >= 1
      ? { limit: Math.floor(limit) }
      : {}),
    ...parseCover(view),
  };
}

/** A cards view's `image`, `imageFit` and `imageAspectRatio`. */
function parseCover(
  view: Mapping,
): Pick<BaseViewConfig, "image" | "imageFit" | "imageAspectRatio"> {
  const { image, imageFit, imageAspectRatio: ratio } = view;
  const isRatio = typeof ratio === "number" && ratio > 0;
  return {
    ...(typeof image === "string" &&
      image.trim() && { image: normalizePropertyId(image) }),
    ...(imageFit === "contain" && { imageFit }),
    ...(isRatio && { imageAspectRatio: ratio }),
  };
}

export function parseBaseYaml(source: string): BaseDefinition {
  const document = loadYaml().parseDocument(source, { uniqueKeys: true });
  if (document.errors.length > 0) {
    throw new Error(document.errors[0]!.message);
  }
  const record: unknown = document.toJS({ maxAliasCount: 100 }) ?? {};
  if (!isMapping(record)) {
    throw new Error(
      t("Query is an invalid format. It should be a YAML object."),
    );
  }
  if (record.views !== undefined && !Array.isArray(record.views)) {
    throw new Error(t("Views must be an array"));
  }
  const filters = parseFilters(record.filters);
  const views = (record.views as unknown[] | undefined) ?? [];
  return {
    ...(filters ? { filters } : {}),
    formulas: parseFormulas(record),
    properties: parseProperties(record),
    summaries: parseSummaryNames(record),
    views:
      views.length > 0
        ? views.map(parseView)
        : [
            {
              type: "table",
              name: "View",
              order: ["file.name"],
              sort: [],
              summaries: {},
            },
          ],
  };
}
