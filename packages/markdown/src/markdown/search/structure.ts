import type { SyntaxNode, Tree } from "@lezer/common";
import { markdownParser as language } from "../dialect/parser";
import { taskMarker } from "../tasks";

export interface Region {
  from: number;
  to: number;
  /** Stretches inside it that are not its own: a task's sub-lists. */
  gaps?: Region[];
  /** A section's: the sections of the headings under its own. */
  subsections?: Region[];
}

/** The stretches of a note that a scope operator looks at one at a time. */
export interface Regions {
  block: Region[];
  section: Region[];
  task: Region[];
  "task-todo": Region[];
  "task-done": Region[];
  /** Without headings, `section:` reads the note as a plain term does. */
  hasHeadings: boolean;
}

export function regions(source: string): Regions {
  const tree = language.parse(source);
  const headings = topHeadings(tree);
  return {
    block: blocks(tree),
    section: sections(headings, source.length),
    hasHeadings: headings.length > 0,
    ...tasks(tree, source),
  };
}

interface Heading {
  from: number;
  level: number;
}

/** A heading in a quote, callout or list starts no section. */
function topHeadings(tree: Tree): Heading[] {
  const found: Heading[] = [];
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    const level = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name)?.[1];
    if (level) {
      found.push({ from: node.from, level: Number(level) });
    }
  }
  return found;
}

/**
 * Each heading to the next one, and the text before the first, which has no
 * heading and so nothing under it.
 */
function sections(headings: readonly Heading[], length: number): Region[] {
  const starts =
    headings[0]?.from === 0
      ? headings
      : [{ from: 0, level: Infinity }, ...headings];
  /** The sections whose headings the next one may be under. */
  const open: { level: number; under: Region[] }[] = [];
  return starts.map(({ from, level }, index) => {
    const section = {
      from,
      to: starts[index + 1]?.from ?? length,
      subsections: [] as Region[],
    };
    while (open.length > 0 && open.at(-1)!.level >= level) {
      open.pop();
    }
    for (const { under } of open) {
      under.push(section);
    }
    open.push({ level, under: section.subsections });
    return section;
  });
}

function isList(node: SyntaxNode): boolean {
  return node.name === "BulletList" || node.name === "OrderedList";
}

/**
 * Each paragraph, heading, table, code block, quote, callout or frontmatter,
 * and each list item without its sub-items. What an item holds after its
 * first sub-list is apart from the item's own line, so each is a block too.
 */
function blocks(tree: Tree): Region[] {
  const found: Region[] = [];
  const visit = (node: SyntaxNode) => {
    if (!isList(node)) {
      found.push({ from: node.from, to: node.to });
      return;
    }
    for (const item of node.getChildren("ListItem")) {
      visitItem(item);
    }
  };
  const visitItem = (item: SyntaxNode) => {
    let subList: number | undefined;
    for (let child = item.firstChild; child; child = child.nextSibling) {
      if (isList(child)) {
        subList ??= child.from;
        visit(child);
      } else if (subList !== undefined) {
        visit(child);
      }
    }
    found.push({ from: item.from, to: subList ?? item.to });
  };
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    visit(node);
  }
  return found;
}

/**
 * A list item from its marker to the end of the last thing in it that is not
 * a sub-list, without the sub-lists before that.
 */
function ownText(item: SyntaxNode): Region {
  const gaps: Region[] = [];
  const lists: Region[] = [];
  let to = item.from;
  for (let child = item.firstChild; child; child = child.nextSibling) {
    if (isList(child)) {
      lists.push({ from: child.from, to: child.to });
    } else if (child.name !== "QuoteMark") {
      // A quote's `>` also opens the lines of a sub-list.
      to = child.to;
      gaps.push(...lists.splice(0));
    }
  }
  return { from: item.from, to, ...(gaps.length > 0 && { gaps }) };
}

/** Each task's own text: all of its list item but the sub-lists. */
function tasks(
  tree: Tree,
  source: string,
): Pick<Regions, "task" | "task-todo" | "task-done"> {
  const found: Pick<Regions, "task" | "task-todo" | "task-done"> = {
    task: [],
    "task-todo": [],
    "task-done": [],
  };
  tree.iterate({
    enter(node) {
      if (node.name !== "ListItem") {
        return;
      }
      const firstLine = source.slice(node.from, node.to).split("\n")[0]!;
      const marker = taskMarker(firstLine);
      if (marker === undefined) {
        return;
      }
      const region = ownText(node.node);
      found.task.push(region);
      found[firstLine[marker] === " " ? "task-todo" : "task-done"].push(region);
    },
  });
  return found;
}
