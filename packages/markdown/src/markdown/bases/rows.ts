import {
  compareCells,
  compareGroupKeys,
  compareText,
  equals,
  matchKeys,
} from "./compare";
import { hasFileField } from "./file-fields";
import { uniqueKey } from "./list-functions";
import { normalizePropertyId, stripPropertyPrefix } from "./parse";
import { propertyKey } from "./property-values";
import { evalPropertyById } from "./runtime";
import type { EvalContext } from "./context";
import type { BaseDefinition, BaseNoteEntry, BaseSortRule } from "./types";
import type { RuntimeVal } from "./values";

/** A file that passed the filters, with the values worked out so far. */
export interface Row {
  entry: BaseNoteEntry;
  ctx: EvalContext;
  values: Map<string, RuntimeVal>;
}

export function rowValue(row: Row, propId: string): RuntimeVal {
  let value = row.values.get(propId);
  if (!value) {
    value = evalPropertyById(propId, row.ctx);
    row.values.set(propId, value);
  }
  return value;
}

/**
 * Whether a base can show a property: a note property of any name, a file
 * field there is (`file.properties` is for formulas), a formula it defines.
 */
export function isColumn(propId: string, definition: BaseDefinition): boolean {
  const name = stripPropertyPrefix(propId);
  if (propId.startsWith("file.")) {
    return name !== "properties" && hasFileField(name);
  }
  return (
    !propId.startsWith("formula.") ||
    propertyKey(Object.keys(definition.formulas), name) !== undefined
  );
}

/**
 * The sort rules on a property the base has: a `file.` field, a formula, or a
 * note property that it defines or that some row has.
 */
function usableRules(
  rules: BaseSortRule[],
  definition: BaseDefinition,
  rows: Row[],
): BaseSortRule[] {
  return rules.filter((rule) => {
    if (!rule.property.startsWith("note.")) {
      return isColumn(rule.property, definition);
    }
    const name = stripPropertyPrefix(rule.property);
    return (
      definition.properties[rule.property] !== undefined ||
      rows.some(
        ({ entry }) =>
          propertyKey(Object.keys(entry.frontmatter ?? {}), name) !== undefined,
      )
    );
  });
}

/**
 * By the view's sort, rows that tie in path order; with none, by file name in
 * natural order.
 */
export function sortRows(
  rows: Row[],
  rules: BaseSortRule[],
  definition: BaseDefinition,
): void {
  const usable = usableRules(rules, definition, rows);
  const by: BaseSortRule[] =
    usable.length > 0 ? usable : [{ property: "file.name", direction: "ASC" }];
  rows.sort((a, b) => {
    for (const { property, direction } of by) {
      const sign = compareCells(
        rowValue(a, normalizePropertyId(property)),
        rowValue(b, normalizePropertyId(property)),
        direction,
      );
      if (sign !== 0) {
        return sign;
      }
    }
    // Rows that sort alike are in the order of their paths.
    return (
      compareText(a.entry.path, b.entry.path) ||
      (a.entry.path < b.entry.path ? -1 : 1)
    );
  });
}

export interface Group {
  key: RuntimeVal;
  rows: Row[];
}

/**
 * The groups of values that are `==`, each under the value first seen. A value
 * of a type and text already met goes to the same group; any other is compared
 * with the groups that could equal it, not with all of them.
 */
function valueGroups() {
  const groups: Group[] = [];
  const met = new Map<string, Group>();
  // Each kept key's groups, by their place in `groups`, earliest first.
  const alike = new Map<string, number[]>();

  const find = (key: RuntimeVal, ctx: EvalContext) => {
    const found = matchKeys(key, "sought", ctx).flatMap(
      (shared) =>
        alike.get(shared)?.find((at) => equals(groups[at]!.key, key, ctx)) ??
        [],
    );
    return found.length > 0 ? groups[Math.min(...found)] : undefined;
  };
  const start = (key: RuntimeVal, ctx: EvalContext) => {
    const group: Group = { key, rows: [] };
    const at = groups.push(group) - 1;
    for (const shared of matchKeys(key, "kept", ctx)) {
      const known = alike.get(shared);
      if (known) {
        known.push(at);
      } else {
        alike.set(shared, [at]);
      }
    }
    return group;
  };
  const groupOf = (key: RuntimeVal, ctx: EvalContext): Group => {
    const id = uniqueKey(key, ctx);
    let group = met.get(id);
    if (!group) {
      group = find(key, ctx) ?? start(key, ctx);
      met.set(id, group);
    }
    return group;
  };
  return { groups, groupOf };
}

/** The rows of each value of `groupBy`, in the order of those values. */
export function groupRows(rows: Row[], groupBy: BaseSortRule): Group[] {
  const { groups, groupOf } = valueGroups();
  for (const row of rows) {
    const key = rowValue(row, normalizePropertyId(groupBy.property));
    groupOf(key, row.ctx).rows.push(row);
  }
  return groups.sort((a, b) =>
    compareGroupKeys(a.key, b.key, groupBy.direction),
  );
}
