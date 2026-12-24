import { t } from "@workshop/l10n";
import { BaseError } from "./errors";
import { contentText } from "./text";
import { isText, type RuntimeVal } from "./values";

/** Items a list, or characters a text, that a formula makes may hold. */
const MAX_LENGTH = 100_000;
const MAX_STEPS = 1_000_000;
/** A view's limit, and what each file it reads adds to it. */
const MAX_VIEW_STEPS = 10_000_000;
const MAX_STEPS_PER_FILE = 1000;
/*
 * A value's size counts each character it holds as 1, and each item or field
 * as 100: roughly what they cost, one against the other, to read and to keep.
 */
const ITEM_SIZE = 100;
const SIZE_PER_STEP = 1000;
/** How large and how deep a list a formula builds may be. */
const MAX_LIST_SIZE = 50_000_000;
const MAX_DEPTH = 100;
/** The size a view's formulas may build and keep, and what each file adds. */
const MAX_VIEW_SIZE = 50_000_000;
const MAX_SIZE_PER_FILE = 10_000;

interface Extent {
  size: number;
  depth: number;
}

const NOTHING: Extent = { size: 0, depth: 0 };
/** A value is never changed once made, so each is measured only once. */
const measured = new WeakMap<RuntimeVal, Extent>();

/** The values `value` holds: a list's items, or what a link shows. */
function partsOf(value: RuntimeVal): Iterable<RuntimeVal> | undefined {
  switch (value.kind) {
    case "list":
      return value.items;
    case "object":
      return value.fields.values();
    case "link":
    case "url":
      return value.display && [value.display];
    default:
      return undefined;
  }
}

function extentOf(value: RuntimeVal): Extent {
  const known = measured.get(value);
  if (known) {
    return known;
  }
  const length = isText(value) ? contentText(value).length : 0;
  const parts = partsOf(value);
  if (!parts) {
    return length === 0 ? NOTHING : { size: length, depth: 0 };
  }
  let size = length;
  let depth = 0;
  for (const part of parts) {
    const inner = extentOf(part);
    size += ITEM_SIZE + inner.size;
    depth = Math.max(depth, inner.depth);
  }
  const extent = { size, depth: depth + 1 };
  measured.set(value, extent);
  return extent;
}

const tooMuchWork = () => new BaseError(t("This formula does too much work."));

/**
 * The work one view's formulas may do, and what it may keep of them.
 * Formulas run on the page's thread, so a runaway one stops with a message
 * instead of freezing the editor or filling its memory.
 */
export class Budget {
  private steps = 0;
  private viewSteps = 0;
  private viewSize = 0;
  private readonly viewLimit: number;
  private readonly viewSizeLimit: number;

  constructor(files = 1) {
    this.viewLimit = MAX_VIEW_STEPS + files * MAX_STEPS_PER_FILE;
    this.viewSizeLimit = MAX_VIEW_SIZE + files * MAX_SIZE_PER_FILE;
  }

  /** A new cell, filter or summary begins. */
  begin(): void {
    this.steps = 0;
  }

  spend(steps = 1): void {
    this.steps += steps;
    this.viewSteps += steps;
    if (
      this.steps > MAX_STEPS ||
      this.viewSteps > this.viewLimit ||
      this.viewSize > this.viewSizeLimit
    ) {
      throw tooMuchWork();
    }
  }

  /** The work of going through `values`, as an operator or a call does. */
  read(...values: RuntimeVal[]): void {
    let size = 0;
    for (const value of values) {
      size += extentOf(value).size;
    }
    this.spend(size / SIZE_PER_STEP);
  }

  /** Refuse a text or list of `length` before it is made. */
  allow(length: number): void {
    if (length > MAX_LENGTH) {
      throw new BaseError(
        t("This formula makes a value longer than {0}.", MAX_LENGTH),
      );
    }
  }

  /** What a call answers: charged, and not nested without end. */
  made(value: RuntimeVal): RuntimeVal {
    // Whatever walks a value, as `toString` does, goes one call deeper a level.
    if (extentOf(value).depth > MAX_DEPTH) {
      throw new BaseError(t("This formula nests lists too deeply."));
    }
    this.read(value);
    return value;
  }

  /** The size of a list being built, once `item` joins one of `size`. */
  grow(size: number, item: RuntimeVal): number {
    const added = ITEM_SIZE + extentOf(item).size;
    const grown = size + added;
    // Counted for the view too: a list built and dropped filled memory as well.
    this.viewSize += added;
    if (grown > MAX_LIST_SIZE) {
      throw tooMuchWork();
    }
    return grown;
  }

  /** A list a formula has put together, which may hold one value many times. */
  built(value: RuntimeVal): RuntimeVal {
    if (extentOf(value).size > MAX_LIST_SIZE) {
      throw tooMuchWork();
    }
    return this.made(value);
  }

  /**
   * A formula's result, which the view holds until it is drawn: once it holds
   * too much, every further step fails.
   */
  keep(result: RuntimeVal): void {
    this.viewSize += extentOf(result).size;
  }
}
