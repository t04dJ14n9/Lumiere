import type { EditorState } from "@codemirror/state";
import { revealRanges } from "../../webview/ui/pointer-selection";
import { WidgetType } from "@codemirror/view";
import { footnoteRegistry } from "../../markdown/metadata/footnote-extract";
import { documentTree, findMatchTouches } from "../livePreview/api";
import type { Footnote } from "../../markdown/metadata/footnotes";
import type { InlineContext, InlineRenderer } from "../livePreview/api";
import type { RenderService } from "../render/api";
import { FootnoteReference, referenceText } from "./reference-widget";
import { followsReference, REFERENCE_LOOKBEHIND } from "./adjacent";

/**
 * Footnotes in Live Preview, LaTeX paper style (a deliberate departure from
 * Obsidian): a reference shows as a superscript of its source label (`[^30]`
 * shows 30), and a definition as that label leading its text. References
 * stay rendered under selections (Ctrl+A included); only a caret, or the find
 * bar's current match, reveals them.
 * Definition markers reveal when a selection touches their first line.
 *
 * Inline `^[body]` has no label, so it shows a number in order of first
 * reference and keeps its body visible after it (Obsidian shows the whole
 * `^[body]` as superscript; we keep the number and leave the body readable so
 * it is not lost when the brackets are replaced).
 */
export function footnoteInline(
  render: RenderService,
  navigate: (jump: () => void) => void = (jump) => jump(),
): InlineRenderer {
  return {
    nodes: ["FootnoteRef", "InlineFootnote"],
    decorate(node, cx) {
      // Live Preview's tree, which may cover only the start of a large note
      // still parsing: enough for every reference on screen, and no parse
      // of the whole note inside a scroll.
      const registry = footnoteRegistry(
        cx.state.doc,
        cx.state.field(documentTree, false),
      );
      const definition = registry.definitions.find(
        (note) => note.label && note.marker === node.from,
      );
      if (definition) {
        decorateDefinition(cx, definition);
        return;
      }
      const note = registry.references.get(node.from);
      if (!note) {
        return;
      }
      // The find bar's match reveals the source, as Obsidian's search
      // highlight does; another selection keeps the number.
      if (
        hasCaretWithin(cx.state, node.from, node.to) ||
        findMatchTouches(cx.state, node.from, node.to)
      ) {
        markReferenceSource(cx, node.from, node.to, note);
        return;
      }
      if (!note.label) {
        decorateInlineFootnote({
          cx,
          from: node.from,
          to: node.to,
          note,
          render,
          navigate,
        });
        return;
      }
      const before = cx.state.doc.sliceString(
        Math.max(0, node.from - REFERENCE_LOOKBEHIND),
        node.from,
      );
      cx.replace(
        node.from,
        node.to,
        new FootnoteReference(note, render, navigate, followsReference(before)),
      );
    },
  };
}

/**
 * Whether a caret (an empty selection range) sits in `from`–`to`, ends
 * included so the caret beside a widget can reach its source. A non-empty
 * selection over the range does not count: it keeps the rendering.
 */
function hasCaretWithin(state: EditorState, from: number, to: number): boolean {
  return revealRanges(state).some(
    (range) => range.empty && range.head >= from && range.head <= to,
  );
}

/**
 * A reference under the caret: faint `[^label]` source; an inline footnote
 * keeps its text readable between faint `^[` and `]`.
 */
function markReferenceSource(
  cx: InlineContext,
  from: number,
  to: number,
  note: Footnote,
): void {
  if (note.label) {
    cx.mark(from, to, "md-syntax-mark");
    return;
  }
  cx.mark(from, from + 2, "md-syntax-mark");
  cx.mark(to - 1, to, "md-syntax-mark");
}

/**
 * Inline footnote off the caret: its number for `^[`, body stays visible
 * (superscript-sized, like Obsidian's raised `^[body]`), closing `]` hidden.
 */
function decorateInlineFootnote(options: {
  cx: InlineContext;
  from: number;
  to: number;
  note: Footnote;
  render: RenderService;
  navigate: (jump: () => void) => void;
}): void {
  const { cx, from, to, note, render, navigate } = options;
  cx.replace(from, from + 2, new FootnoteReference(note, render, navigate));
  if (from + 2 < to - 1) {
    cx.mark(from + 2, to - 1, "mw-footnote-inline-body");
  }
  if (to - 1 < to) {
    cx.hide(to - 1, to);
  }
}

function decorateDefinition(cx: InlineContext, note: Footnote): void {
  const doc = cx.state.doc;
  const markerEnd = Math.min(note.marker + note.label.length + 4, doc.length);
  const first = doc.lineAt(note.marker);
  if (cx.revealed(first.from, first.to)) {
    cx.mark(note.marker, markerEnd, "mw-footnote-marker");
  } else {
    // The space after `]:` goes with the marker; the number keeps its own gap.
    const spaceEnd = doc.sliceString(markerEnd, markerEnd + 1) === " " ? 1 : 0;
    cx.replace(
      note.marker,
      markerEnd + spaceEnd,
      new DefinitionNumber(referenceText(note)),
    );
  }
  const last = doc.lineAt(Math.min(note.to, doc.length));
  for (let line = first.number; line <= last.number; line++) {
    cx.line(
      doc.line(line).from,
      line === first.number
        ? "mw-footnote-def"
        : "mw-footnote-def is-continued",
    );
  }
  // Obsidian keeps the blank line after a footnote definition at footnote
  // size (0.875em). Lumiere used to leave it at body size (OBSIDIAN_LAYOUT).
  const trailing = last.number + 1;
  if (trailing <= doc.lines) {
    const blank = doc.line(trailing);
    if (blank.length === 0) {
      cx.line(blank.from, "mw-footnote-def is-continued");
    }
  }
}

/** The superscript number that leads a rendered definition. */
export class DefinitionNumber extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: DefinitionNumber): boolean {
    return other instanceof DefinitionNumber && other.text === this.text;
  }
  override toDOM(): HTMLElement {
    const sup = document.createElement("sup");
    sup.className = "mw-footnote-number";
    sup.textContent = this.text;
    return sup;
  }
}
