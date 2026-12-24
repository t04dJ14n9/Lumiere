import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ensureSyntaxTree } from "@codemirror/language";
import { CodeMirror } from "@replit/codemirror-vim";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { smartListsWebview } from "../../../src/plugins/smartLists/webview";
import { installVimSmartListContinue } from "../../../src/plugins/vim/webview";

function viewAt(text: string): { view: EditorView; cm: CodeMirror } {
  const head = text.indexOf("|");
  let state = EditorState.create({
    doc: text.replace("|", ""),
    selection: { anchor: head },
    extensions: [markdownLanguageSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  state = state.update({}).state;
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch(...specs: TransactionSpec[]) {
      state = state.update(...specs).state;
    },
  } as unknown as EditorView;
  return { view, cm: new CodeMirror(view) };
}

/**
 * The page's two halves, run as written: smart lists' effect sets the list
 * hook, then Vim's install patches `o`. Returns what undoes both.
 */
function installPage(): () => void {
  const undo: (() => void)[] = [];
  const ctx = {
    effect(run: () => unknown) {
      const cleanup = run();
      if (typeof cleanup === "function") {
        undo.push(cleanup as () => void);
      }
    },
    editor: { extend: () => undefined },
  };
  smartListsWebview.apply(ctx as never, undefined as never);
  installVimSmartListContinue(ctx as never);
  return () => undo.reverse().forEach((stop) => stop());
}

test("vim's o on an ordered list continues it, as Enter does", () => {
  const stop = installPage();
  try {
    const { view, cm } = viewAt("1. Alpha\n2. Charlie|");
    CodeMirror.commands.newlineAndIndentContinueComment(cm);
    const at = view.state.selection.main.head;
    const marked = view.state.sliceDoc(0, at) + "|" + view.state.sliceDoc(at);
    assert.equal(marked, "1. Alpha\n2. Charlie\n3. |");
  } finally {
    stop();
  }
});

test("vim's o off a list falls back to a plain newline", () => {
  const stop = installPage();
  try {
    const { view, cm } = viewAt("plain|");
    CodeMirror.commands.newlineAndIndentContinueComment(cm);
    assert.equal(view.state.doc.toString(), "plain\n");
  } finally {
    stop();
  }
});

/** The note after Vim opens a line after `|`, as `o` and `O` both do. */
function openedAt(text: string): string {
  const { view, cm } = viewAt(text);
  CodeMirror.commands.newlineAndIndentContinueComment(cm);
  const at = view.state.selection.main.head;
  return view.state.sliceDoc(0, at) + "|" + view.state.sliceDoc(at);
}

test("vim's o and O leave an empty quoted line, item or marker as it is", () => {
  const stop = installPage();
  try {
    // `O` opens below the line above, so that line must not change.
    for (const [before, opened] of [
      ["> para one\n>|\n> para two", "> para one\n>\n> |\n> para two"],
      ["> > |\nnext", "> > \n> > |\nnext"],
      ["- |\n- next", "- \n- |\n- next"],
      ["- a\n  - |", "- a\n  - \n  - |"],
      ["1. |\n2. next", "1. \n2. |\n2. next"],
      ["- [ ] |", "- [ ] \n- [ ] |"],
      ["> - |", "> - \n> - |"],
      ["# |", "# \n|"],
      ["> [!note] |", "> [!note] \n> |"],
      ["[^a]: |", "[^a]: \n|"],
    ] as const) {
      assert.equal(openedAt(before), opened, before);
    }
  } finally {
    stop();
  }
});

test("stopping the page gives back Vim's own o command", () => {
  const before = CodeMirror.commands.newlineAndIndentContinueComment;
  const stop = installPage();
  assert.notEqual(CodeMirror.commands.newlineAndIndentContinueComment, before);
  stop();
  assert.equal(CodeMirror.commands.newlineAndIndentContinueComment, before);
});
