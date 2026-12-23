import { linkRest } from "../../markdown/link-trigger";

/** A table row ends a cell at `|`, so a link in one writes it `\|`. */
export function inRow<Item extends { insert: string; replaceLink?: unknown }>(
  item: Item,
): Item {
  // A Markdown link has no `|` of its own to separate a display text.
  return item.replaceLink
    ? item
    : { ...item, insert: item.insert.replace("|", "\\|") };
}

/** How an accepted suggestion changes the wikilink the caret is inside. */
export interface Retarget {
  insert: string;
  /** How much of the text after the caret `insert` takes the place of. */
  replaced: number;
}

/**
 * A suggestion picked inside an existing link replaces the rest of its old
 * target, `#heading` included, and keeps its alias. Finishing the link puts
 * the caret after `]]`, so `insert` then runs that far; Tab leaves it inside.
 * Nothing when only `]]`, or no closed link, follows the caret.
 */
export function retarget(
  after: string,
  item: { insert: string; replaceLink?: boolean | undefined },
  finish: boolean,
): Retarget | undefined {
  const rest = linkRest(after);
  if (!rest || (!rest.target && !rest.alias)) {
    return undefined;
  }
  if (item.replaceLink) {
    return {
      insert: withText(item.insert, rest.alias),
      replaced: rest.length,
    };
  }
  // The link's own alias wins over an alias suggestion's.
  const target = rest.alias ? item.insert.split(/\\?\|/u)[0]! : item.insert;
  return finish
    ? { insert: `${target}${rest.alias}]]`, replaced: rest.length }
    : { insert: target, replaced: rest.target.length };
}

/** A Markdown link with the wikilink's alias, if it had one, as its text. */
function withText(link: string, alias: string): string {
  const text = alias.replace(/^\\?\|/u, "").replace(/[\\[\]]/gu, "\\$&");
  return text
    ? link.replace(/^\[(?:\\.|[^\\\]])*\]/u, () => `[${text}]`)
    : link;
}
