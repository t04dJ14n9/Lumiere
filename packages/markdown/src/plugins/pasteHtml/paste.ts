import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { insertWhenReady } from "../../webview/ui/slow-insert";
import type { PasteData } from "./api";
export function acceptsHtml(state: EditorState): boolean {
  let node = syntaxTree(state).resolveInner(state.selection.main.from, 1);
  for (;;) {
    if (["FencedCode", "CodeBlock", "InlineCode"].includes(node.name)) {
      return false;
    }
    if (!node.parent) {
      return true;
    }
    node = node.parent;
  }
}
/**
 * Paste `data` once its asynchronous transforms (image imports can take
 * 45 s) are done, where it was made: see `insertWhenReady`.
 */
export function pasteTransformed(options: {
  view: EditorView;
  data: PasteData;
  transform(data: PasteData): Promise<PasteData>;
  isLive(): boolean;
}): Promise<boolean> {
  const { view, data, transform, isLive } = options;
  return insertWhenReady({
    view,
    isLive,
    userEvent: "input.paste",
    make: async () => (await transform(data)).text,
  });
}
