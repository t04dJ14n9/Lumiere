import {
  inferPropertyKind,
  reservedPropertyKind,
  validPropertyName,
  type PropertyKind,
  type PropertyTypes,
} from "./types";
import { foldPropertyName } from "./vault-rename";

/** Obsidian's four orders: both ways by number of notes and by name. */
export const PROPERTY_SORT_ORDERS = [
  "frequency",
  "frequencyReverse",
  "name",
  "nameReverse",
] as const;
export type PropertySortOrder = (typeof PROPERTY_SORT_ORDERS)[number];

/** One property of the vault, as a row of All Properties shows it. */
export interface PropertyRow {
  /** The folded name the row stands for. */
  readonly key: string;
  /** The spelling most notes use. */
  readonly name: string;
  /** The notes that have it, each counted once. */
  readonly count: number;
  /** The registered or built-in type, else the one every value suggests, else `mixed`. */
  readonly kind: PropertyKind | "mixed";
  readonly isInferred: boolean;
}

/** What one note says about one property. */
interface NoteProperty {
  readonly name: string;
  /** Undefined for an empty value, which suggests no type. */
  readonly kind: PropertyKind | undefined;
}

interface Total {
  count: number;
  readonly spellings: Map<string, number>;
  readonly kinds: Map<PropertyKind, number>;
}

/**
 * The properties of a set of notes, kept up to date one note at a time: a
 * changed note costs the size of its own properties, not the vault's.
 */
export class PropertyCensus {
  private readonly notes = new Map<string, readonly NoteProperty[]>();
  private readonly totals = new Map<string, Total>();

  /** Record a note's properties, or forget the note when `undefined`. */
  set(path: string, values: Record<string, unknown> | undefined): void {
    this.forget(path);
    const properties = values && noteProperties(values);
    if (!properties || properties.length === 0) {
      return;
    }
    this.notes.set(path, properties);
    for (const property of properties) {
      this.count(property, 1);
    }
  }

  forget(path: string): void {
    const before = this.notes.get(path);
    if (!before) {
      return;
    }
    this.notes.delete(path);
    for (const property of before) {
      this.count(property, -1);
    }
  }

  rows(types: PropertyTypes, sort: PropertySortOrder): PropertyRow[] {
    const rows = [...this.totals].map(([key, total]) => row(key, total, types));
    return rows.sort(comparer(sort));
  }

  private count(property: NoteProperty, step: 1 | -1): void {
    const key = foldPropertyName(property.name);
    let total = this.totals.get(key);
    if (!total) {
      total = { count: 0, spellings: new Map(), kinds: new Map() };
      this.totals.set(key, total);
    }
    total.count += step;
    addTo(total.spellings, property.name, step);
    if (property.kind) {
      addTo(total.kinds, property.kind, step);
    }
    if (total.count === 0) {
      this.totals.delete(key);
    }
  }
}

/** A note's properties, one per folded name: a note counts once for each. */
function noteProperties(values: Record<string, unknown>): NoteProperty[] {
  const seen = new Set<string>();
  const properties: NoteProperty[] = [];
  for (const [name, value] of Object.entries(values)) {
    const key = foldPropertyName(name);
    if (!validPropertyName(name) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    properties.push({ name, kind: valueKind(name, value) });
  }
  return properties;
}

function valueKind(name: string, value: unknown): PropertyKind | undefined {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }
  return inferPropertyKind(name, value);
}

function addTo<T>(counts: Map<T, number>, item: T, step: 1 | -1): void {
  const next = (counts.get(item) ?? 0) + step;
  if (next > 0) {
    counts.set(item, next);
  } else {
    counts.delete(item);
  }
}

function row(key: string, total: Total, types: PropertyTypes): PropertyRow {
  const name = mostUsed(total.spellings);
  const declared = reservedPropertyKind(name) ?? types[key];
  if (declared) {
    return { key, name, count: total.count, kind: declared, isInferred: false };
  }
  const kinds = [...total.kinds.keys()];
  const kind = kinds.length > 1 ? "mixed" : (kinds[0] ?? "text");
  return { key, name, count: total.count, kind, isInferred: true };
}

/** The spelling with the most notes; the first seen of equals. */
function mostUsed(spellings: ReadonlyMap<string, number>): string {
  let best = "";
  let bestCount = 0;
  for (const [spelling, count] of spellings) {
    if (count > bestCount) {
      best = spelling;
      bestCount = count;
    }
  }
  return best;
}

function comparer(
  sort: PropertySortOrder,
): (left: PropertyRow, right: PropertyRow) => number {
  const byName = (left: PropertyRow, right: PropertyRow) =>
    left.name.localeCompare(right.name);
  switch (sort) {
    case "frequency":
      return (left, right) => right.count - left.count || byName(left, right);
    case "frequencyReverse":
      return (left, right) => left.count - right.count || byName(left, right);
    case "name":
      return byName;
    case "nameReverse":
      return (left, right) => byName(right, left);
  }
}
