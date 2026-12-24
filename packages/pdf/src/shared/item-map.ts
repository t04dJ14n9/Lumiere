/**
 * Which characters the engine (PDFium) reads are the characters of each text
 * item PDF.js reads: the two number a page's text differently, and Obsidian's
 * `selection=` numbers are PDF.js's. The characters inside an item's box are
 * found, and the item's own string is aligned with their text.
 */

/** A text item as PDF.js's `getTextContent` gives it, in PDF user space (y up). */
export interface TextItem {
  str: string;
  /** `[a, b, c, d, x, y]`: the item's baseline direction, up direction and origin. */
  transform: readonly number[];
  width: number;
  height: number;
  vertical: boolean;
}

/** An engine character with a box: its text, and the box's middle in page space. */
export interface PageChar {
  text: string;
  x: number;
  y: number;
}

/** A page's box in PDF user space: left, bottom, right, top. */
export type CropBox = readonly [number, number, number, number];

export interface ItemMap {
  readonly items: readonly TextItem[];
  /** For each offset of item `index`'s string, its characters (none for a space). */
  charsOf(index: number): readonly (readonly number[] | undefined)[];
  /** The character nearest the offset along the item's box, for an offset nothing aligned. */
  nearestChar(index: number, offset: number): number | undefined;
  /** Whether the character holds nothing to select: a space, or no box. */
  isBlank(char: number): boolean;
}

/** Text as both engines are compared: no spaces or invisible characters. */
export function foldText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\s\p{Cc}\u00ad\ufffe\uffff\u200b-\u200f]+/gu, "")
    .replace(/[\u2010\u2011\u2012\u2212]/g, "-");
}

/** Characters are filed by height, so an item looks at few of them. */
const BAND = 20;

interface PlacedChar {
  index: number;
  text: string;
  /** Middle, in PDF user space. */
  x: number;
  y: number;
}

/** A character inside an item's box, `along` its baseline. */
interface Hit {
  index: number;
  text: string;
  along: number;
}

export function createItemMap(
  items: readonly TextItem[],
  chars: readonly (PageChar | undefined)[],
  crop: CropBox,
): ItemMap {
  const [left, , , top] = crop;
  const texts = chars.map((char) => (char ? foldText(char.text) : ""));
  const bands = new Map<number, PlacedChar[]>();
  chars.forEach((char, index) => {
    const text = texts[index]!;
    if (!char || !text) {
      return;
    }
    const placed = { index, text, x: char.x + left, y: top - char.y };
    const band = Math.floor(placed.y / BAND);
    const filed = bands.get(band);
    if (filed) {
      filed.push(placed);
    } else {
      bands.set(band, [placed]);
    }
  });
  const hits = new Map<number, Hit[]>();
  const hitsOf = (index: number): Hit[] => {
    const found = hits.get(index) ?? charsInBox(bands, items[index]!);
    hits.set(index, found);
    return found;
  };
  const maps = new Map<number, (number[] | undefined)[]>();
  return {
    items,
    charsOf(index) {
      const map = maps.get(index) ?? alignItem(items[index]!, hitsOf(index));
      maps.set(index, map);
      return map;
    },
    nearestChar(index, offset) {
      const item = items[index]!;
      const length = item.vertical ? item.height : item.width;
      const wanted = ((offset + 0.5) / item.str.length) * length;
      const distance = (hit: Hit): number => Math.abs(hit.along - wanted);
      return hitsOf(index).reduce<Hit | undefined>(
        (best, hit) => (!best || distance(hit) < distance(best) ? hit : best),
        undefined,
      )?.index;
    },
    isBlank: (char) => !texts[char],
  };
}

/** The characters whose middle is in the item's box, in the engine's order. */
function charsInBox(
  bands: ReadonlyMap<number, readonly PlacedChar[]>,
  item: TextItem,
): Hit[] {
  const { inside, lowest, highest } = boxOf(item);
  const found: Hit[] = [];
  for (
    let band = Math.floor(lowest / BAND);
    band <= Math.floor(highest / BAND);
    band++
  ) {
    for (const { index, text, x, y } of bands.get(band) ?? []) {
      const along = inside(x, y);
      if (along !== undefined) {
        found.push({ index, text, along });
      }
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/**
 * The item's box: how far along its baseline a point inside it is, and the
 * heights it spans. A horizontal item reaches a little below its baseline for
 * descenders; a vertical font's origin is the top middle of a column.
 */
function boxOf(item: TextItem): {
  inside: (x: number, y: number) => number | undefined;
  lowest: number;
  highest: number;
} {
  const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = item.transform;
  const baseline = Math.hypot(a, b) || 1;
  const upright = Math.hypot(c, d) || 1;
  const [ux, uy, vx, vy] = [
    a / baseline,
    b / baseline,
    c / upright,
    d / upright,
  ];
  const { width } = item;
  const height = item.height || upright;
  if (item.vertical) {
    return {
      inside(px, py) {
        const down = (x - px) * vx + (y - py) * vy;
        const across = (px - x) * ux + (py - y) * uy;
        const isIn =
          down >= -1 && down <= height + 1 && Math.abs(across) <= 0.6 * width;
        return isIn ? down : undefined;
      },
      lowest: y - height - 1,
      highest: y + 1,
    };
  }
  const ys = [-0.4, 1].flatMap((k) => [
    y + k * height * vy,
    y + width * uy + k * height * vy,
  ]);
  return {
    inside(px, py) {
      const along = (px - x) * ux + (py - y) * uy;
      const up = (px - x) * vx + (py - y) * vy;
      const isIn =
        along >= -1 &&
        along <= width + 1 &&
        up >= -0.4 * height &&
        up <= height;
      return isIn ? along : undefined;
    },
    lowest: Math.min(...ys) - 1,
    highest: Math.max(...ys) + 1,
  };
}

/** Folded text with, for each of its units, what it came from. */
interface Units {
  text: string;
  from: number[];
}

function units(parts: Iterable<readonly [string, number]>): Units {
  const out: Units = { text: "", from: [] };
  for (const [text, from] of parts) {
    out.text += text;
    for (let n = 0; n < text.length; n++) {
      out.from.push(from);
    }
  }
  return out;
}

/** The item's characters by the offset of its string they are. */
function alignItem(
  item: TextItem,
  hits: readonly Hit[],
): (number[] | undefined)[] {
  const offsets: [string, number][] = [];
  let offset = 0;
  for (const point of item.str) {
    offsets.push([foldText(point), offset]);
    offset += point.length;
  }
  const own = units(offsets);
  const theirs = units(hits.map((hit) => [hit.text, hit.index]));
  const map = new Array<number[] | undefined>(item.str.length);
  for (const [mine, its] of pairUnits(own.text, theirs.text)) {
    (map[own.from[mine]!] ??= []).push(theirs.from[its]!);
  }
  return map;
}

/**
 * Pairs of positions of two strings along their longest common subsequence.
 * What is left between two matches, a glyph the engines read differently, is
 * paired in order.
 */
export function pairUnits(a: string, b: string): [number, number][] {
  const table = commonLengths(a, b);
  const width = b.length + 1;
  const pairs: [number, number][] = [];
  let restA: number[] = [];
  let restB: number[] = [];
  const settle = (): void => {
    if (restB.length > 0) {
      restA.forEach((mine, n) => {
        const share = Math.floor((n * restB.length) / restA.length);
        pairs.push([mine, restB[share]!]);
      });
    }
    restA = [];
    restB = [];
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      settle();
      pairs.push([i++, j++]);
    } else if (
      j >= b.length ||
      (i < a.length && table[(i + 1) * width + j]! >= table[i * width + j + 1]!)
    ) {
      restA.push(i++);
    } else {
      restB.push(j++);
    }
  }
  settle();
  return pairs;
}

/** `table[i * (b.length + 1) + j]`: the common length of `a` from `i` and `b` from `j`. */
function commonLengths(a: string, b: string): Uint16Array {
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  return table;
}
