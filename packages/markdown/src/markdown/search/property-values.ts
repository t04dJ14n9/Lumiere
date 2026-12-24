/** A property's value as a result row writes it, and where each item is in it. */
export interface ShownValue {
  text: string;
  /** The values a term is tested on, one at a time; `at` -1 is not written. */
  items: { value: unknown; at: number }[];
}

export function shownValue(value: unknown): ShownValue {
  if (!Array.isArray(value)) {
    return { text: written(value), items: [{ value, at: 0 }] };
  }
  let text = "";
  const items = leaves(value).map((item) => {
    // Obsidian leaves empty, zero and false items out of the row.
    if (item === null || item === "" || item === 0 || item === false) {
      return { value: item, at: -1 };
    }
    text += text ? " " : "";
    const at = text.length;
    text += written(item);
    return { value: item, at };
  });
  return { text, items };
}

/**
 * The items of a list and of the lists in it: an unquoted `[[link]]` in
 * frontmatter is a list in a list. A list that holds itself, as a YAML alias
 * can make one, is read once.
 */
function leaves(list: unknown[], within = new Set<unknown>()): unknown[] {
  within.add(list);
  const found = list.flatMap((item) => {
    if (!Array.isArray(item)) {
      return [item];
    }
    return within.has(item) ? [] : leaves(item, within);
  });
  within.delete(list);
  return found;
}

function written(value: unknown): string {
  if (value === null) {
    return "null";
  }
  return typeof value === "object" ? "[object Object]" : String(value);
}
