import { syntaxTree } from "@codemirror/language";
import {
  isRevealFrozen,
  revealMovedWithoutSelection,
} from "../../webview/ui/pointer-selection";
import type { SyntaxNodeRef } from "@lezer/common";
import { StateEffect, type ChangeDesc, type Range } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import type { CodeTokenRange } from "./code-highlight";
import type * as CodeHighlighter from "./code-highlight";
import {
  FenceFlair,
  codeSegments,
  fenceInfo,
  fenceOpenLine,
  fenceRevealed,
  setFenceHover,
} from "./fence-flair";

const ready = StateEffect.define<null>();
interface CachedCode {
  text: string;
  language: string;
  tokens: CodeTokenRange[];
}

/** Use the same lazy highlighter in editable fences and rendered code. */
export class CodeSource {
  decorations: DecorationSet = Decoration.none;
  private readonly copy: (text: string, button: HTMLButtonElement) => void;
  private highlighter?: typeof CodeHighlighter;
  private readonly languageLoads = new Map<string, "loading" | "ready">();
  private destroyed = false;
  private cache = new Map<number, CachedCode>();

  constructor(
    view: EditorView,
    copy: (text: string, button: HTMLButtonElement) => void,
  ) {
    this.copy = copy;
    this.build(view);
  }

  private build(view: EditorView): void {
    const marks: Range<Decoration>[] = [];
    const next = new Map<number, CachedCode>();
    const visited = new Set<number>();
    for (const visible of view.visibleRanges) {
      syntaxTree(view.state).iterate({
        from: visible.from,
        to: visible.to,
        enter: (node) => {
          if (node.name === "HTMLBlock" && !visited.has(node.from)) {
            visited.add(node.from);
            this.highlightHtml(view, node, marks, next);
            return false;
          }
          if (node.name !== "FencedCode" || visited.has(node.from)) {
            return;
          }
          visited.add(node.from);
          this.flair(view, node, marks);
          const highlighted = this.highlightFence(view, node);
          if (!highlighted) {
            return false;
          }
          const { segments, cached } = highlighted;
          next.set(node.from, cached);
          for (const { from, to, classes } of documentRanges(
            segments,
            cached.tokens,
          )) {
            if (to > visible.from && from < visible.to) {
              marks.push(Decoration.mark({ class: classes }).range(from, to));
            }
          }
          return false;
        },
      });
    }
    this.cache = next;
    this.decorations = Decoration.set(marks, true);
  }

  /** The label and copy button, in the opening fence line it hides. */
  private flair(
    view: EditorView,
    node: SyntaxNodeRef,
    marks: Range<Decoration>[],
  ): void {
    if (fenceRevealed(view.state, node)) {
      return;
    }
    const { language, code } = fenceInfo(view.state, node);
    marks.push(
      Decoration.widget({
        side: 1,
        widget: new FenceFlair(language, code, this.copy),
      }).range(view.state.doc.lineAt(node.from).to),
    );
  }

  /**
   * A revealed HTML block keeps its syntax colours, as in Obsidian: tag
   * names, attributes, values and dim angle brackets.
   */
  private highlightHtml(
    view: EditorView,
    node: SyntaxNodeRef,
    marks: Range<Decoration>[],
    next: Map<number, CachedCode>,
  ): void {
    if (!fenceRevealed(view.state, node)) {
      return;
    }
    const language = "html";
    if (!this.highlighter || this.languageLoads.get(language) !== "ready") {
      this.loadHighlighter(view, language);
      return;
    }
    const text = view.state.sliceDoc(node.from, node.to);
    const previous = this.cache.get(node.from);
    const cached =
      previous?.text === text && previous.language === language
        ? previous
        : {
            text,
            language,
            tokens: this.highlighter.tokenRanges(text, language),
          };
    next.set(node.from, cached);
    for (const token of cached.tokens) {
      marks.push(
        Decoration.mark({ class: token.classes }).range(
          node.from + token.from,
          node.from + token.to,
        ),
      );
    }
  }

  private highlightFence(view: EditorView, node: SyntaxNodeRef) {
    const segments = codeSegments(node);
    const { language, code: text } = fenceInfo(view.state, node);
    if (segments.length === 0 || !language) {
      return undefined;
    }
    if (!this.highlighter || this.languageLoads.get(language) !== "ready") {
      this.loadHighlighter(view, language);
      return undefined;
    }
    const previous = this.cache.get(node.from);
    const cached =
      previous?.text === text && previous.language === language
        ? previous
        : {
            text,
            language,
            tokens: this.highlighter.tokenRanges(text, language),
          };
    return { segments, cached };
  }

  private loadHighlighter(view: EditorView, language: string): void {
    if (this.languageLoads.has(language)) {
      return;
    }
    this.languageLoads.set(language, "loading");
    void import("./code-highlight")
      .then(async (module) => {
        await module.loadLanguage(language);
        this.highlighter = module;
        this.languageLoads.set(language, "ready");
        if (!this.destroyed && view.dom.isConnected) {
          view.dispatch({ effects: ready.of(null) });
        }
      })
      .catch(() => {
        this.languageLoads.delete(language);
      });
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) {
      this.cache = movedCache(this.cache, update.changes);
    }
    if (update.view.composing) {
      this.decorations = this.decorations.map(update.changes);
      return;
    }
    if (
      update.docChanged ||
      (update.selectionSet && !isRevealFrozen(update.state)) ||
      revealMovedWithoutSelection(update.startState, update.state) ||
      update.viewportChanged ||
      syntaxTree(update.startState) !== syntaxTree(update.state) ||
      update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(ready)),
      )
    ) {
      this.build(update.view);
    }
  }

  destroy(): void {
    this.destroyed = true;
  }
}

/**
 * Token offsets within the joined code, as document ranges. A token that
 * runs over a line end is split around the next line's list or quote markup.
 */
export function documentRanges(
  segments: readonly { from: number; to: number }[],
  tokens: readonly CodeTokenRange[],
): CodeTokenRange[] {
  const starts: number[] = [];
  let length = 0;
  for (const segment of segments) {
    starts.push(length);
    length += segment.to - segment.from;
  }
  const ranges: CodeTokenRange[] = [];
  for (const token of tokens) {
    for (
      let index = segmentAt(starts, token.from);
      index < segments.length && starts[index]! < token.to;
      index++
    ) {
      const { from, to } = segments[index]!;
      const offset = from - starts[index]!;
      const range = {
        from: Math.max(from, offset + token.from),
        to: Math.min(to, offset + token.to),
        classes: token.classes,
      };
      if (range.from < range.to) {
        ranges.push(range);
      }
    }
  }
  return ranges;
}

/** The last segment starting at or before `offset`. */
function segmentAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle]! <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/**
 * The cache moved with the blocks it describes, so an edit above a fence
 * does not tokenise it again. An entry is used only when its text and
 * language still match, so a key that lands on another block is harmless.
 */
function movedCache(
  cache: Map<number, CachedCode>,
  changes: ChangeDesc,
): Map<number, CachedCode> {
  const moved = new Map<number, CachedCode>();
  for (const [from, cached] of cache) {
    moved.set(changes.mapPos(from, 1), cached);
  }
  return moved;
}

/** Highlighted fences, with a copy button that writes through `copy`. */
export const codeSource = (
  copy: (text: string, button: HTMLButtonElement) => void,
) =>
  ViewPlugin.define((view) => new CodeSource(view, copy), {
    decorations: (plugin) => plugin.decorations,
    eventHandlers: {
      compositionend(_event, view) {
        queueMicrotask(() => {
          if (view.dom.isConnected) {
            view.dispatch({ effects: ready.of(null) });
          }
        });
      },
      // Obsidian: Copy appears for the whole fence, not only the opening strip.
      mouseover(event, view) {
        if (!(event.target instanceof Element)) {
          return;
        }
        setFenceHover(
          view.contentDOM,
          fenceOpenLine(event.target.closest(".cm-line")),
        );
      },
      mouseout(event, view) {
        const related = event.relatedTarget;
        if (related instanceof Element && view.contentDOM.contains(related)) {
          const open = fenceOpenLine(related.closest(".cm-line"));
          if (open) {
            setFenceHover(view.contentDOM, open);
            return;
          }
        }
        setFenceHover(view.contentDOM, null);
      },
    },
  });
