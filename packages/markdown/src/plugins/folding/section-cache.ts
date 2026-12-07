import { StateField, type Transaction } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { changedBlocks, documentTree } from "../livePreview/api";

type Span = { from: number; to: number };

// Only sections expensive enough to walk are remembered. Small sections
// are cheaper to find again than to carry through every edit.
const sections = new WeakMap<Tree, Map<number, Span>>();

export function knownSection(tree: Tree, at: number): Span | undefined {
  return sections.get(tree)?.get(at);
}

export function rememberSection(tree: Tree, at: number, range: Span): void {
  let known = sections.get(tree);
  if (!known) {
    known = new Map();
    sections.set(tree, known);
  }
  known.set(at, range);
}

function containsHeading(tree: Tree, span: Span): boolean {
  let node = span.from
    ? tree.topNode.childAfter(span.from - 1)
    : tree.topNode.firstChild;
  for (; node && node.from <= span.to; node = node.nextSibling) {
    if (/^(?:Setext|ATX)Heading[1-6]$/.test(node.name)) {
      return true;
    }
  }
  return false;
}

function carrySections(tr: Transaction): void {
  const before = tr.startState.field(documentTree, false);
  const known = before && sections.get(before);
  if (!known || before.length !== tr.startState.doc.length || !tr.docChanged) {
    return;
  }
  const after = tr.state.field(documentTree, false);
  const region = changedBlocks(tr);
  if (
    !after ||
    after.length !== tr.newDoc.length ||
    !region ||
    containsHeading(after, region)
  ) {
    return;
  }
  const back = tr.changes.invertedDesc;
  if (
    containsHeading(before, {
      from: back.mapPos(region.from, -1),
      to: back.mapPos(region.to, 1),
    })
  ) {
    return;
  }
  // All headings survived in order. The last section's end follows EOF,
  // including text appended there.
  for (const [at, range] of known) {
    rememberSection(after, tr.changes.mapPos(at, 1), {
      from: tr.changes.mapPos(range.from, -1),
      to: tr.changes.mapPos(range.to, 1),
    });
  }
}

export const sectionCarry = StateField.define<null>({
  create: () => null,
  update(value, tr) {
    carrySections(tr);
    return value;
  },
});
