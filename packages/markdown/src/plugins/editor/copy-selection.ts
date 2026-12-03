import { selectsRenderedBlockText } from "../../webview/ui/rendered-text-selection";

/** What Copy needs of the editor view. */
export interface CopySource {
  readonly dom: HTMLElement;
  readonly state: {
    readonly selection: { readonly ranges: readonly { empty: boolean }[] };
  };
  focus(): void;
}

/** What Cut needs of the editor view: Copy's, and whether the note is read-only. */
export interface CutSource extends CopySource {
  readonly state: CopySource["state"] & { readonly readOnly: boolean };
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

/**
 * Ctrl/Cmd+X, as `keepEditKeys` runs it: cut the selection and report
 * whether there was one (an empty selection is left to Vim's Ctrl+X =
 * decrement, and a read-only note to the browser).
 *
 * A rendered block's text cannot be removed, so with a label selected Cut
 * only copies it. Cutting CodeMirror's own selection instead would remove
 * text the reader is not looking at, and `focus()` would wipe the label's
 * selection first.
 */
export function cutEditorSelection(view: CutSource): boolean {
  const doc = view.dom.ownerDocument;
  if (selectsRenderedBlockText(view.dom, doc.getSelection())) {
    return doc.execCommand("copy");
  }
  if (view.state.readOnly) {
    return false;
  }
  if (view.state.selection.ranges.every((range) => range.empty)) {
    return false;
  }
  view.focus();
  return doc.execCommand("cut");
}
