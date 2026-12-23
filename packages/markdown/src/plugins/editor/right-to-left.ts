import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  Direction,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

const isolatedCode = Decoration.mark({
  attributes: { style: "direction: ltr; unicode-bidi: isolate" },
  bidiIsolate: Direction.LTR,
});

function codeSpans(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  let added = -1;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        // A span cut by a gap between visible ranges is met twice.
        if (node.name === "InlineCode" && node.from > added) {
          builder.add(node.from, node.to, isolatedCode);
          added = node.from;
        }
      },
    });
  }
  return builder.finish();
}

const leftToRightLine = Decoration.line({ class: "md-ltr-line" });

/**
 * The lines of fenced and indented code. Live Preview's code line class is not
 * there in Source mode, so these are marked here.
 */
export function codeBlockLines(
  view: Pick<EditorView, "state" | "visibleRanges">,
): DecorationSet {
  const { doc } = view.state;
  const builder = new RangeSetBuilder<Decoration>();
  let added = 0;
  const addLines = (from: number, to: number) => {
    const last = doc.lineAt(to).number;
    for (let number = doc.lineAt(from).number; number <= last; number++) {
      // A block cut by a gap between visible ranges is met twice.
      if (number > added) {
        const start = doc.line(number).from;
        builder.add(start, start, leftToRightLine);
        added = number;
      }
    }
  };
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        if (node.name === "FencedCode" || node.name === "CodeBlock") {
          addLines(Math.max(node.from, from), Math.min(node.to, to));
        }
      },
    });
  }
  return builder.finish();
}

const codeLeftToRight = ViewPlugin.fromClass(
  class {
    spans: DecorationSet;
    lines: DecorationSet;
    constructor(view: EditorView) {
      this.spans = codeSpans(view);
      this.lines = codeBlockLines(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      ) {
        this.spans = codeSpans(update.view);
        this.lines = codeBlockLines(update.view);
      }
    }
  },
  {
    decorations: (plugin) => plugin.spans,
    provide: (plugin) => [
      EditorView.decorations.of(
        (view) => view.plugin(plugin)?.lines ?? Decoration.none,
      ),
      // CodeMirror orders text itself to move the caret: tell it what CSS does.
      EditorView.bidiIsolatedRanges.of(
        (view) => view.plugin(plugin)?.spans ?? Decoration.none,
      ),
    ],
  },
);

/**
 * A right-to-left note's code stays left to right: each line is measured in its
 * own direction (code block lines are marked for the stylesheet to turn), and
 * inline code is isolated.
 */
export const rightToLeftText = [
  EditorView.perLineTextDirection.of(true),
  codeLeftToRight,
];
