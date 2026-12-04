import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
export const action = Schema.union([
  "save",
  "undo",
  "redo",
  "close",
  "saveClose",
  "openAsText",
  "toggleTextEditor",
  "quickOpen",
]);
export const protocol = defineProtocol("commands", {
  requests: {
    inspectorViewport: {
      params: Schema.object({}),
      result: Schema.object({
        width: Schema.number().min(0),
        height: Schema.number().min(0),
      }),
    },
    action: { params: Schema.object({ action }), result: Schema.boolean() },
    run: {
      params: Schema.object({ command: Schema.string().max(128) }),
      result: Schema.boolean(),
    },
  },
  notifications: {
    inspector: Schema.object({ open: Schema.boolean() }),
  },
});
