import { syntaxTree } from "@codemirror/language";
import {
  isRevealFrozen,
  revealMovedWithoutSelection,
} from "../../webview/ui/pointer-selection";
import type { SyntaxNodeRef } from "@lezer/common";
import { StateEffect, type Range } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import type * as CodeHighlighter from "./code-highlight";
import {
  addBlockMarks,
  colorBlock,
  movedBlocks,
  type CodeBlockSource,
  type ColoredBlock,
} from "./block-colors";
import {
  FenceFlair,
  codeSegments,
  fenceLanguage,
  fenceOpenLine,
  fenceRevealed,
  setFenceHover,
} from "./fence-flair";

const ready = StateEffect.define<null>();

/** Typing has paused after this long without an edit. */
const PAUSE_MS = 500;

/** One build's marks and coloured blocks, and the part of the note on screen. */
interface Painting {
  marks: Range<Decoration>[];
  blocks: Map<number, ColoredBlock>;
  shown: { from: number; to: number };
}

/** Use the same lazy highlighter in editable fences and rendered code. */
export class CodeSource {
  decorations: DecorationSet = Decoration.none;
  private readonly copy: (text: string, button: HTMLButtonElement) => void;
  private highlighter?: typeof CodeHighlighter;
  private readonly languageLoads = new Map<string, "loading" | "ready">();
  private destroyed = false;
  private blocks = new Map<number, ColoredBlock>();
  private pause: ReturnType<typeof setTimeout> | undefined;

  constructor(
    view: EditorView,
    copy: (text: string, button: HTMLButtonElement) => void,
  ) {
    this.copy = copy;
    this.build(view);
  }

  private build(view: EditorView): void {
    const ranges = view.visibleRanges;
    const painting: Painting = {
      marks: [],
      blocks: new Map(),
      shown: { from: ranges[0]?.from ?? 0, to: ranges.at(-1)?.to ?? 0 },
    };
    const visited = new Set<number>();
    for (const visible of ranges) {
      syntaxTree(view.state).iterate({
        from: visible.from,
        to: visible.to,
        enter: (node) => {
          if (node.name === "HTMLBlock" && !visited.has(node.from)) {
            visited.add(node.from);
            this.highlightHtml(view, node, painting);
            return false;
          }
          if (node.name !== "FencedCode" || visited.has(node.from)) {
            return;
          }
          visited.add(node.from);
          this.flair(view, node, painting.marks);
          this.highlightFence(view, node, painting);
          return false;
        },
      });
    }
    this.blocks = painting.blocks;
    this.decorations = Decoration.set(painting.marks, true);
  }

  /** The label and copy button, in the opening fence line it hides. */
  private flair(
    view: EditorView,
    node: SyntaxNodeRef,
    marks: Range<Decoration>[],
  ): void {
    // With no closing fence nothing is hidden, so nothing stands in for it.
    const isClosed = node.node.getChildren("CodeMark").length > 1;
    if (!isClosed || fenceRevealed(view.state, node)) {
      return;
    }
    const language = fenceLanguage(view.state, node);
    marks.push(
      Decoration.widget({
        side: 1,
        widget: new FenceFlair(language, this.copy),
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
    painting: Painting,
  ): void {
    if (!fenceRevealed(view.state, node)) {
      return;
    }
    const { from, to } = node;
    const segments = [{ from, to }];
    this.paint(view, { from, to, language: "html", segments }, painting);
  }

  private highlightFence(
    view: EditorView,
    node: SyntaxNodeRef,
    painting: Painting,
  ): void {
    const segments = codeSegments(node);
    const language = fenceLanguage(view.state, node);
    if (segments.length === 0 || !language) {
      return;
    }
    const { from, to } = node;
    this.paint(view, { from, to, language, segments }, painting);
  }

  private paint(
    view: EditorView,
    source: CodeBlockSource,
    { marks, blocks, shown }: Painting,
  ): void {
    const { from, language } = source;
    if (!this.highlighter || this.languageLoads.get(language) !== "ready") {
      this.loadHighlighter(view, language);
      return;
    }
    const previous = this.blocks.get(from);
    const colored = colorBlock(
      view.state,
      source,
      previous,
      this.highlighter.highlightSource,
    );
    if (colored.provisional && colored !== previous) {
      this.recolorOnPause(view);
    }
    blocks.set(from, colored);
    addBlockMarks(marks, colored, source, shown);
  }

  private recolorOnPause(view: EditorView): void {
    clearTimeout(this.pause);
    this.pause = setTimeout(() => {
      this.pause = undefined;
      if (view.composing) {
        this.recolorOnPause(view);
        return;
      }
      for (const [from, block] of this.blocks) {
        if (block.provisional) {
          this.blocks.delete(from);
        }
      }
      if (view.dom.isConnected) {
        view.dispatch({ effects: ready.of(null) });
      }
    }, PAUSE_MS);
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
      this.blocks = movedBlocks(this.blocks, update.changes);
      if (this.pause !== undefined) {
        this.recolorOnPause(update.view);
      }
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
    clearTimeout(this.pause);
  }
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
