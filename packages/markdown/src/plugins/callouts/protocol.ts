import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";

export const protocol = defineProtocol("callouts", {
  requests: {
    /** Ask the reader for a callout type; empty when dismissed. */
    pickType: {
      params: Schema.object({
        /** The type written now, which the list ticks. */
        current: Schema.string().max(8192).optional(),
      }),
      result: Schema.object({
        type: Schema.string().max(8192).optional(),
        remove: Schema.boolean().optional(),
      }),
    },
  },
  notifications: {},
});
