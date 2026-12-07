import {
  PROPERTY_SORT_ORDERS,
  type PropertySortOrder,
} from "../../markdown/properties/census";
import { contributionId } from "../../shared/setting-schema";

export const VIEW_ID = contributionId("allProperties");
export const SHOW_COMMAND = contributionId("properties.showAll");
export const LIST_NOTES_COMMAND = contributionId("properties.listNotes");
export const RENAME_COMMAND = contributionId("properties.renameInVault");
export const SORT_SETTING = "properties.viewSort";
/** The `contextValue` of a property's row, which its context menu matches. */
export const ROW_CONTEXT = contributionId("property");

/** The context key that is true while the view is in the order. */
export const SORT_CONTEXTS: Record<PropertySortOrder, string> = {
  frequency: `${VIEW_ID}.sortFrequency`,
  frequencyReverse: `${VIEW_ID}.sortFrequencyReverse`,
  name: `${VIEW_ID}.sortName`,
  nameReverse: `${VIEW_ID}.sortNameReverse`,
};

/** The title-bar command that shows the order as checked. */
export const SORT_COMMANDS: Record<PropertySortOrder, string> = {
  frequency: `${VIEW_ID}.sortByFrequency`,
  frequencyReverse: `${VIEW_ID}.sortByFrequencyReverse`,
  name: `${VIEW_ID}.sortByName`,
  nameReverse: `${VIEW_ID}.sortByNameReverse`,
};

/** The checked order's command cycles forward to the next order. */
export const NEXT_SORT: Record<PropertySortOrder, PropertySortOrder> = {
  frequency: "frequencyReverse",
  frequencyReverse: "name",
  name: "nameReverse",
  nameReverse: "frequency",
};

export function parseSortOrder(value: unknown): PropertySortOrder {
  return PROPERTY_SORT_ORDERS.includes(value as PropertySortOrder)
    ? (value as PropertySortOrder)
    : "frequency";
}

/** Which property of which vault a row stands for. */
export interface PropertyRowRef {
  readonly root: string;
  readonly key: string;
}

/**
 * A row's id carries its vault and folded name, so a row clicked or opened
 * after the view moved to another vault still acts on its own.
 */
export function propertyRowId(ref: PropertyRowRef): string {
  return JSON.stringify(["property", ref.root, ref.key]);
}

export function parsePropertyRowId(id: unknown): PropertyRowRef | undefined {
  if (typeof id !== "string") {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(id);
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed[0] === "property" &&
      typeof parsed[1] === "string" &&
      typeof parsed[2] === "string"
    ) {
      return { root: parsed[1], key: parsed[2] };
    }
  } catch {
    return undefined;
  }
  return undefined;
}
