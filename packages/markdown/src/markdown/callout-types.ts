/** A callout type as Obsidian's aliases name it: `[!tldr]` is `abstract`. */
const ALIASES: Readonly<Record<string, string>> = {
  summary: "abstract",
  tldr: "abstract",
  hint: "tip",
  important: "tip",
  check: "success",
  done: "success",
  help: "question",
  faq: "question",
  caution: "warning",
  attention: "warning",
  fail: "failure",
  missing: "failure",
  error: "danger",
  cite: "quote",
};

/**
 * The main type a written one stands for, which gives its icon and colour:
 * lower case, runs of spaces as hyphens, its `|metadata` left out, an alias
 * followed.
 */
export function calloutKind(written: string): string {
  const type = written.split("|")[0]!.trim().toLowerCase().replace(/\s+/g, "-");
  // Own keys only: `constructor` and `__proto__` are types, not inherited members.
  return Object.hasOwn(ALIASES, type) ? ALIASES[type]! : type;
}
