import test from "node:test";
import assert from "node:assert/strict";
import {
  EditorSelection,
  EditorState,
  type Transaction,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { pastePlainText } from "./paste-plain";

function editor(state: EditorState) {
  const view = {
    state,
    dom: { isConnected: true },
    dispatch(spec: Parameters<EditorState["update"]>[0], extra: object) {
      const transaction: Transaction = view.state.update(spec, extra);
      view.state = transaction.state;
    },
  };
  return view;
}

async function paste(clipboard: string, carets: number[], readOnly = false) {
  const view = editor(
    EditorState.create({
      doc: "ab\ncd",
      selection: EditorSelection.create(
        carets.map((at) => EditorSelection.cursor(at)),
      ),
      extensions: [
        EditorState.allowMultipleSelections.of(true),
        EditorState.readOnly.of(readOnly),
      ],
    }),
  );
  await pastePlainText(view as unknown as EditorView, async () => clipboard);
  return view.state.doc.toString();
}

test("Paste as plain text inserts the clipboard's text at every caret", async () => {
  assert.equal(await paste("<b>x</b>", [1]), "a<b>x</b>b\ncd");
  assert.equal(await paste("1\r\n2", [2]), "ab1\n2\ncd");
  assert.equal(await paste("x", [2, 5]), "abx\ncdx");
  assert.equal(await paste("1\n2", [2, 5]), "ab1\ncd2");
  assert.equal(await paste("x", [1], true), "ab\ncd");
});
