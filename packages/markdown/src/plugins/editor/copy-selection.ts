import { selectsRenderedBlockText } from "../../webview/ui/rendered-text-selection";

/** What Copy needs of the editor view. */
export interface CopySource {
  readonly dom: HTMLElement;
  readonly state: {
    readonly selection: { readonly ranges: readonly { empty: boolean }[] };
  };
  focus(): void;
}

/**
 * Ctrl/Cmd+C, as `keepEditKeys` runs it: copy the selection and report
 * whether there was one (an empty selection is left to Vim's Ctrl+C = Esc).
 *
 * Text selected inside a rendered block, such as a Mermaid label, is the
 * browser's selection and CodeMirror never sees it. Its own selection is
 * then stale, or empty, and `focus()` would write that over the reader's
 * before `copy` took it. So the browser's selection is copied as it is.
 */
export function copyEditorSelection(view: CopySource): boolean {
  const doc = view.dom.ownerDocument;
  if (selectsRenderedBlockText(view.dom, doc.getSelection())) {
    return doc.execCommand("copy");
  }
  if (view.state.selection.ranges.every((range) => range.empty)) {
    return false;
  }
  view.focus();
  return doc.execCommand("copy");
}
