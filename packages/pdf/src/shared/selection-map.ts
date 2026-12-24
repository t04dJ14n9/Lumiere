/**
 * Obsidian's `selection=` numbers, to and from the engine's characters:
 * `beginItem, beginOffset, endItem, endOffset`, the end offset exclusive and
 * 0 meaning "the end of the item before".
 */
import type { ItemMap } from "./item-map";
import type { PdfPlace } from "./pdf-location";

type Selection = NonNullable<PdfPlace["selection"]>;

export interface CharRange {
  start: number;
  count: number;
}

/** What a selection names on a page: its end characters, and the ranges to paint. */
export interface SelectionChars {
  first: number;
  last: number;
  ranges: CharRange[];
}

interface Ends {
  i: number;
  a: number;
  j: number;
  b: number;
}

export function selectionPlace(
  map: ItemMap,
  selection: Selection,
): SelectionChars | undefined {
  const ends = normalize(map, selection);
  if (!ends) {
    return undefined;
  }
  // Painted item by item, as Obsidian does, so an order the two engines
  // disagree on does not drag other text in.
  const perItem: number[][] = [];
  for (let k = ends.i; k <= ends.j; k++) {
    if (map.items[k]!.str.trim()) {
      perItem.push(charsWithin(map, k, ends));
    }
  }
  const painted = perItem.flat();
  // An end item with nothing aligned gives way to the next one inward.
  const first =
    perItem.find((chars) => chars.length > 0)?.[0] ??
    map.nearestChar(ends.i, ends.a);
  const last =
    perItem
      .filter((chars) => chars.length > 0)
      .at(-1)
      ?.at(-1) ?? map.nearestChar(ends.j, ends.b - 1);
  if (first === undefined || last === undefined) {
    return undefined;
  }
  const chars = [...new Set([...painted, first, last])].sort((x, y) => x - y);
  return {
    first,
    last,
    ranges: paintRanges(chars, (char) => map.isBlank(char)),
  };
}

/** The characters of item `k` that the selection takes, in the string's order. */
function charsWithin(map: ItemMap, k: number, ends: Ends): number[] {
  return map
    .charsOf(k)
    .slice(k === ends.i ? ends.a : 0, k === ends.j ? ends.b : undefined)
    .flatMap((chars) => chars ?? []);
}

function normalize(map: ItemMap, [i, a, j, b]: Selection): Ends | undefined {
  const { items } = map;
  let [end, offset] = [j, b];
  if (offset === 0) {
    end -= 1;
    offset = items[end]?.str.length ?? 0;
  }
  const start = items[i];
  const stop = items[end];
  if (!start || !stop || i > end) {
    return undefined;
  }
  let from = Math.min(a, start.str.length);
  // Not in the middle of a surrogate pair.
  if (from > 0 && /[\udc00-\udfff]/.test(start.str[from] ?? "")) {
    from -= 1;
  }
  const to = Math.min(offset, stop.str.length);
  return i === end && to <= from ? undefined : { i, a: from, j: end, b: to };
}

/** Sorted characters as ranges; a gap of only blank characters is bridged. */
export function paintRanges(
  chars: readonly number[],
  isBlank: (char: number) => boolean,
): CharRange[] {
  const ranges: CharRange[] = [];
  let next = 0;
  for (const char of chars) {
    let gap = next;
    while (gap < char && isBlank(gap)) {
      gap++;
    }
    const range = ranges.at(-1);
    if (range && gap >= char) {
      range.count = char + 1 - range.start;
    } else {
      ranges.push({ start: char, count: 1 });
    }
    next = char + 1;
  }
  return ranges;
}

/**
 * The numbers for characters `[start, end)` of the page: the first and the
 * last of them that an item holds, in item order. Undefined when none does.
 */
export function selectionOfRange(
  map: ItemMap,
  start: number,
  end: number,
): Selection | undefined {
  const held = heldChars(map);
  let first: Held | undefined;
  let last: Held | undefined;
  for (let char = start; char < end && !first; char++) {
    first = held.get(char);
  }
  for (let char = end - 1; char >= start && !last; char--) {
    last = held.get(char);
  }
  if (!first || !last) {
    return undefined;
  }
  if (isAfter(first, last)) {
    [first, last] = [last, first];
  }
  return [first.item, first.offset, last.item, last.end];
}

/** Where a character is in the items: item, offset, and the offset after it. */
interface Held {
  item: number;
  offset: number;
  end: number;
}

function isAfter(a: Held, b: Held): boolean {
  return a.item > b.item || (a.item === b.item && a.offset > b.offset);
}

function heldChars(map: ItemMap): Map<number, Held> {
  const held = new Map<number, Held>();
  map.items.forEach(({ str }, item) => {
    if (!str.trim()) {
      return;
    }
    map.charsOf(item).forEach((chars, offset) => {
      const end = offset + (str.codePointAt(offset)! > 0xffff ? 2 : 1);
      for (const char of chars ?? []) {
        if (!held.has(char)) {
          held.set(char, { item, offset, end });
        }
      }
    });
  });
  return held;
}
