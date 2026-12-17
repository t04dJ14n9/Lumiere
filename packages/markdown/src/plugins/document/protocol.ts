import { ChangeSet } from "@codemirror/state";
import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
const change = new Schema<unknown[]>(
  (value) => {
    ChangeSet.fromJSON(value);
    return value as unknown[];
  },
  { type: "array" },
);
const version = new Schema<number>(
  (v) => {
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
      throw new Error("Invalid version");
    }
    return v;
  },
  { type: "integer", minimum: 0 },
);
// Never carries the document text: a broadcast reaches every panel on every
// keystroke, and a panel that missed one recovers through `catchUp` instead.
export const updates = Schema.object({
  version,
  updates: Schema.array(
    Schema.object({ clientID: Schema.string().max(128), changes: change }),
  ),
});
export const protocol = defineProtocol("document", {
  requests: {
    push: {
      params: Schema.object({
        version,
        changes: Schema.array(change).max(512),
        group: Schema.string().max(128).optional(),
      }),
      // Whether the panel may hold its next typing in this group (sync.ts).
      result: Schema.boolean(),
    },
    flush: { params: Schema.object({}), result: Schema.boolean() },
    // The revisions a panel missed, from the version it has synchronized.
    catchUp: { params: Schema.object({ version }), result: updates },
  },
  // A panel says which revision it has applied, so the host can drop the
  // revisions every panel has. The panel coalesces them: only the last matters.
  notifications: {
    updates,
    ack: Schema.object({ version }),
    // A panel's flush was cut short by the save deadline with edits unapplied
    // (`unsaved: true`), and those edits have since landed (`false`).
    unsaved: Schema.object({ unsaved: Schema.boolean() }),
  },
});
