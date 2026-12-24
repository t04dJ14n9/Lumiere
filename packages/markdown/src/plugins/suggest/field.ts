import { EditorState } from "@codemirror/state";
import type { Context } from "@workshop/core";
import type { FieldEdit, FieldSuggestion, SuggestionTrigger } from "./api";
import { protocol, type Suggestion } from "./protocol";
import { acceptedEdit } from "./completion";

/** The link list the editor would show for `text` with the caret at `caret`. */
export async function fieldSuggestions(
  ctx: Context,
  text: string,
  caret: number,
): Promise<readonly FieldSuggestion[]> {
  const state = EditorState.create({ doc: text });
  const trigger = ctx.bail("suggest/trigger", { state, pos: caret });
  if (!trigger || "options" in trigger) {
    return [];
  }
  const items = await ctx.rpc.call(protocol, "query", {
    kind: trigger.kind,
    query: trigger.query,
    ...(trigger.note === undefined ? {} : { note: trigger.note }),
    ...(trigger.bare && { bare: true }),
    wikilinks: true,
  });
  // A block without an id would need one written from outside the editor.
  return items
    .filter((item) => !item.blockId)
    .map((item) => {
      const accepted = { state, caret, item, trigger };
      return {
        label: item.label,
        detail: item.detail,
        enter: fieldEdit(accepted, false),
        tab: fieldEdit(accepted, true),
      };
    });
}

function fieldEdit(
  accepted: {
    state: EditorState;
    caret: number;
    item: Suggestion;
    trigger: SuggestionTrigger;
  },
  tab: boolean,
): FieldEdit {
  const { state, caret, item, trigger } = accepted;
  const range = { from: trigger.from, to: caret };
  const next = state.update(
    acceptedEdit(state, { range, item, trigger, tab }),
  ).state;
  return { text: next.doc.toString(), caret: next.selection.main.head };
}
