import type { Text } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { parser, GFM } from "@lezer/markdown";
import { frontmatter } from "./frontmatter";
import { math } from "./math";
import { tags } from "./tags";
import { footnotes } from "./footnotes";
import { wiki } from "./wiki";
import { highlight } from "./highlight";
import { highlightEmphasis } from "./highlight-emphasis";
import { comments } from "./comments";
import { tasks } from "./tasks";
import { tableRows } from "./table-rows";
import { htmlPairs } from "./html-pairs";

/**
 * Lezer Markdown dialect shared by the host, workers and webview. Editor-only
 * CodeMirror language props live in `language.ts` so the extension host never
 * loads `@codemirror/language` / `@codemirror/view` for vault indexing.
 */
export const markdownParser = parser.configure([
  GFM,
  tableRows,
  tasks,
  frontmatter,
  math,
  tags,
  footnotes,
  wiki,
  highlight,
  highlightEmphasis,
  comments,
  htmlPairs,
]);

const trees = new WeakMap<Text, Tree>();

/**
 * The tree of `doc`, parsed once and kept. It takes no old fragments: an
 * opening `---` depends on a closing line far below it, which Lezer's reuse
 * cannot know (`language.ts` decides what the editor's parse may reuse), so
 * a tree reused from them could be stale, and the cache would keep it.
 */
export function parseMarkdown(doc: Text): Tree {
  let tree = trees.get(doc);
  if (!tree) {
    tree = markdownParser.parse(doc.toString());
    trees.set(doc, tree);
  }
  return tree;
}

/** The tree `parseMarkdown` already made for `doc`, without parsing. */
export function cachedMarkdown(doc: Text): Tree | undefined {
  return trees.get(doc);
}

export function rememberParsedMarkdown(doc: Text, tree: Tree): Tree {
  trees.set(doc, tree);
  return tree;
}
