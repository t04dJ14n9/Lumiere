import type { SyntaxNode, Tree } from "@lezer/common";
import { markdownParser } from "../../markdown/dialect";
import { linkDestination } from "../../markdown/html/helpers";
import { externalScheme } from "../../shared/link-policy";
import { referenceLinkAt } from "./caret-link";

/** A link as it is written in a note. */
export interface SourceLink {
  /** What it names, escapes and entities resolved: the address Copy URL takes. */
  href: string;
  wiki: boolean;
  /** Whether it names a web page, mail address or app rather than a vault file. */
  external: boolean;
  /**
   * What Edit Link selects, as in Obsidian: all between a wikilink's brackets,
   * a Markdown link's destination (without its title or `<>`), a reference
   * link's label, or a whole bare URL.
   */
  select: { from: number; to: number };
}

/** Whether a node is a link, an embed or a URL, the first preferred. */
const RANKS: Readonly<Record<string, number>> = {
  Link: 0,
  WikiLink: 0,
  Image: 1,
  WikiEmbed: 1,
  URL: 2,
};

/** The link, embed or URL of `tree` that the position `at` is in or beside. */
function linkNodesAt(tree: Tree, at: number): SyntaxNode[] {
  const found: SyntaxNode[] = [];
  tree.iterate({
    from: at,
    to: at,
    enter(node) {
      if (node.name in RANKS) {
        found.push(node.node);
      }
    },
  });
  // Of two that touch, the one the position is inside; a linked image is its
  // link's. The sort is stable, so an outer node stays before an inner one.
  const beside = (node: SyntaxNode) => Number(node.to === at);
  return found.sort(
    (a, b) => beside(a) - beside(b) || RANKS[a.name]! - RANKS[b.name]!,
  );
}

function wikiLink(text: string, node: SyntaxNode): SourceLink {
  const from = node.from + (node.name === "WikiEmbed" ? 3 : 2);
  const to = node.to - 2;
  return {
    href: text.slice(from, to).split(/\\?\|/u)[0]!,
    wiki: true,
    external: false,
    select: { from, to },
  };
}

/** A Markdown destination, or a URL written as text. */
function destinationLink(text: string, url: SyntaxNode): SourceLink {
  const written = text.slice(url.from, url.to);
  const isAngled = written.startsWith("<") && written.endsWith(">");
  const inner = isAngled ? 1 : 0;
  const select = { from: url.from + inner, to: url.to - inner };
  const parent = url.parent?.name;
  // A URL on its own, `<…>` or not, is a web or mail address as it stands.
  const isBare = !["Link", "Image", "LinkReference"].includes(parent ?? "");
  const href = isBare ? written : linkDestination(written);
  return {
    href,
    wiki: false,
    external: isBare || externalScheme(href) !== undefined,
    select,
  };
}

/** `[text][label]` or `[text][]`; a `[label]` alone is not followed. */
function referenceLink(
  text: string,
  node: SyntaxNode,
  context: { note: string; tree: Tree },
): SourceLink | undefined {
  const label = node.getChild("LinkLabel");
  const textEnd = node.getChildren("LinkMark")[1];
  if (!label || !textEnd) {
    return undefined;
  }
  const found = referenceLinkAt(
    text,
    node.from + 1,
    context.note,
    context.tree,
  );
  if (!found) {
    return undefined;
  }
  const written = { from: label.from + 1, to: label.to - 1 };
  const select =
    written.to > written.from
      ? written
      : { from: node.from + 1, to: textEnd.from };
  return {
    ...found,
    external: externalScheme(found.href) !== undefined,
    select,
  };
}

/**
 * The link, embed or bare URL at `at` in `text`. `note` holds the reference
 * definitions when `text` is only a part of it (a table cell).
 */
export function sourceLinkAt(
  text: string,
  at: number,
  note: string = text,
  tree: Tree = markdownParser.parse(text),
): SourceLink | undefined {
  for (const node of linkNodesAt(tree, at)) {
    if (node.name === "WikiLink" || node.name === "WikiEmbed") {
      return wikiLink(text, node);
    }
    const url = node.name === "URL" ? node : node.getChild("URL");
    const link = url
      ? destinationLink(text, url)
      : referenceLink(text, node, { note, tree });
    if (link) {
      return link;
    }
  }
  return undefined;
}
