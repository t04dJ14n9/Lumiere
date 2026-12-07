import type { Text } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { parseMarkdown } from "../../markdown/dialect";

import { knownSection, rememberSection } from "./section-cache";

interface FoldRange {
  from: number;
  to: number;
}
interface CachedFold {
  end: number;
  tree: Tree;
  range: FoldRange | null;
}
const folds = new WeakMap<Text, Map<number, CachedFold>>();
const headingLevel = (name: string) =>
  Number(/^(?:ATX|Setext)Heading([1-6])$/.exec(name)?.[1] ?? 0);

/** Lines to search below for a Setext underline before asking the tree. */
const SETEXT_LOOKAHEAD_LINES = 64;

/**
 * Whether a heading may start on the line at `start`, without the syntax
 * tree: an ATX mark, or text whose paragraph ends in a Setext underline.
 * That paragraph may run over several lines; past the lookahead the tree
 * decides.
 */
function canStartHeading(doc: Text, start: number): boolean {
  const line = doc.lineAt(start);
  if (/^ {0,3}#/.test(line.text)) {
    return true;
  }
  if (!line.text.trim()) {
    return false;
  }
  const last = Math.min(doc.lines, line.number + SETEXT_LOOKAHEAD_LINES);
  for (let number = line.number + 1; number <= last; number++) {
    const text = doc.line(number).text;
    if (/^ {0,3}(?:=+|-+)\s*$/.test(text)) {
      return true;
    }
    if (!text.trim()) {
      return false;
    }
  }
  return last < doc.lines;
}

/**
 * The gutter asks about visible lines; it needs no labels or other metadata.
 *
 * `syntax` may cover only a prefix of a large note that is still parsing:
 * a line past it has no fold yet, and a section that runs to its end folds
 * to its last parsed line for now. The gutter asks again when the tree
 * grows, and the cache answers only for the tree it was computed from.
 */
export function headingFold(
  doc: Text,
  start: number,
  end: number,
  syntax?: Tree,
): FoldRange | null {
  if (!canStartHeading(doc, start)) {
    return null;
  }
  const tree = syntax ?? parseMarkdown(doc);
  if (end > tree.length) {
    return null;
  }
  let cache = folds.get(doc);
  if (!cache) {
    cache = new Map();
    folds.set(doc, cache);
  }
  const cached = cache.get(start);
  if (cached?.end === end && cached.tree === tree) {
    return cached.range;
  }
  let heading: SyntaxNode | undefined;
  tree.iterate({
    from: start,
    to: end,
    enter(node) {
      if (heading) {
        return false;
      }
      if (node.from >= start && node.from <= end && headingLevel(node.name)) {
        // A heading inside a list item, quote or callout does not fold, as
        // in Obsidian, which does not count it as the note's heading.
        if (node.node.parent?.name === "Document") {
          heading = node.node;
        }
        return false;
      }
      return undefined;
    },
  });
  // A prefix ends at the start of its first unparsed line; stop before
  // that line break so the fold never pulls the next line up.
  const limit = tree.length < doc.length ? tree.length - 1 : doc.length;
  const range = heading ? sectionFold(tree, heading, limit) : null;
  cache.set(start, { end, tree, range });
  return range;
}

function sectionFold(
  tree: Tree,
  heading: SyntaxNode,
  limit: number,
): FoldRange | null {
  const known = limit === tree.length && knownSection(tree, heading.from);
  if (known) {
    return known;
  }
  let siblings = 0;
  const level = headingLevel(heading.name);
  let to = Math.min(heading.parent?.to ?? limit, limit);
  // The next heading of the same or a higher level ends the section.
  for (let next = heading.nextSibling; next; next = next.nextSibling) {
    siblings++;
    const nextLevel = headingLevel(next.name);
    if (nextLevel && nextLevel <= level) {
      to = Math.max(heading.to, next.from - 1);
      break;
    }
  }
  const range = to > heading.to ? { from: heading.to, to } : null;
  if (range && limit === tree.length && siblings > 64) {
    rememberSection(tree, heading.from, range);
  }
  return range;
}
