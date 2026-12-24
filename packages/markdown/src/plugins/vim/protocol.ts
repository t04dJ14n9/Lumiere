import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";

export const protocol = defineProtocol("vim", {
  requests: {},
  notifications: {
    /** The focused editor's Vim status, as Vim's panel would show it. */
    status: Schema.object({ text: Schema.string().max(256) }),
  },
});
