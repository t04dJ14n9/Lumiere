import type {
  ValueChoice,
  ValueChoices,
  ValueLookup,
} from "./value-suggestions";

/** Where the values a property field offers come from. */
export interface ValueSources {
  /** What other notes have under this property. */
  values(key: string): Promise<readonly string[]>;
  tags(query: string): Promise<readonly string[]>;
  /** The link list the editor itself shows for `[[` typed like this. */
  links(text: string, caret: number): Promise<readonly ValueChoice[]>;
}

/** Text, List and Tags fields' suggestions, `present` being a list's items. */
export function propertyValueLookup(
  sources: ValueSources,
  key: string,
  present: readonly string[],
): ValueLookup {
  const isTags = key.toLowerCase() === "tags";
  let values: Promise<readonly string[]> | undefined;
  return async (text, caret): Promise<ValueChoices> => {
    if (isTags) {
      const used = new Set(present.map((tag) => tag.replace(/^#/, "")));
      const tags = await sources.tags(text.replace(/^#/, ""));
      return {
        choices: tags
          .filter((tag) => !used.has(tag))
          .map((tag) => ({
            label: tag,
            text: tag,
            completion: { text: tag, caret: tag.length },
          })),
        selected: text ? 0 : -1,
      };
    }
    const selected = namesTarget(text) ? 0 : -1;
    if (text.startsWith("[[")) {
      return { choices: await sources.links(text, caret), selected };
    }
    values ??= sources.values(key);
    const choices = matchingValues(await values, text)
      .filter((value) => !present.includes(value))
      .map((value) => ({ label: value, text: value }));
    return { choices, selected };
  };
}

/**
 * Whether a Text or List field's text is far enough along for Enter to take the
 * first row. Before that, Enter keeps exactly what was typed.
 */
function namesTarget(text: string): boolean {
  // A bare link opening names nothing yet, and `[[^` only asks to search blocks.
  const isUnnamedLink = text === "[[" || text.startsWith("[[^");
  return text !== "" && !text.startsWith("#") && !isUnnamedLink;
}

/** The exact value first, then those starting with the query, in given order. */
export function matchingValues(
  values: readonly string[],
  query: string,
): string[] {
  const text = query.toLowerCase();
  const rank = (value: string) => {
    if (value === query) {
      return 0;
    }
    return value.toLowerCase().startsWith(text) ? 1 : 2;
  };
  return values
    .filter((value) => value.toLowerCase().includes(text))
    .sort((left, right) => rank(left) - rank(right))
    .slice(0, 50);
}
