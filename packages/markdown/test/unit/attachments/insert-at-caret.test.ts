import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { BlockType, type EditorView } from "@codemirror/view";
import { insertWhenReady } from "../../../src/webview/ui/slow-insert";

function view(
  doc: string,
  anchor: number,
  head = anchor,
  /** Where a block drawn as a widget (a table, a callout) ends. */
  widgetTo?: number,
): EditorView {
  const target = {
    lineBlockAt: (pos: number) =>
      widgetTo !== undefined && pos <= widgetTo
        ? { type: BlockType.WidgetRange, to: widgetTo }
        : { type: BlockType.Text, to: target.state.doc.lineAt(pos).to },
    state: EditorState.create({ doc, selection: { anchor, head } }),
    dispatch(spec: Parameters<EditorState["update"]>[0]) {
      target.state = target.state.update(spec).state;
    },
  };
  return target as unknown as EditorView;
}

const saved = (view: EditorView, at?: number, embed?: string) =>
  insertWhenReady({
    view,
    isLive: () => true,
    userEvent: at === undefined ? "input.paste" : "input.drop",
    make: async () => embed,
    ...(at === undefined ? {} : { at }),
  });

test("a pasted image's embed replaces the selection, inside its line", async () => {
  const list = view("1. first item\n2. second", 9);
  await saved(list, undefined, "![[s]]");
  assert.equal(list.state.doc.toString(), "1. first ![[s]]item\n2. second");
  const selected = view("> keep REPLACEME", 7, 16);
  await saved(selected, undefined, "![[s]]");
  assert.equal(selected.state.doc.toString(), "> keep ![[s]]");
});

test("a dropped image's embed goes where it was dropped", async () => {
  const note = view("alpha beta", 0);
  await saved(note, 6, "![[s]]");
  assert.equal(note.state.doc.toString(), "alpha ![[s]]beta");
});

test("a drop on a rendered block goes after it, not into its source", async () => {
  const table = "| a | b |\n| - | - |\n| one | two |";
  // A widget reports a drop at its own start or end.
  for (const at of [0, table.length]) {
    const note = view(`${table}\nafter`, 0, 0, table.length);
    await saved(note, at, "![[s]]");
    assert.equal(note.state.doc.toString(), `${table}\n\n![[s]]\n\nafter`);
  }
});

test("an image that could not be saved leaves the selection alone", async () => {
  const note = view("keep me", 0, 7);
  assert.equal(await saved(note), false);
  assert.equal(note.state.doc.toString(), "keep me");
});
