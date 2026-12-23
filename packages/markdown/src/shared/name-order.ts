/** Obsidian compares names numerically: "Note 2" before "Note 10". */
export const NAME_ORDER = new Intl.Collator(undefined, {
  usage: "sort",
  sensitivity: "base",
  numeric: true,
});
