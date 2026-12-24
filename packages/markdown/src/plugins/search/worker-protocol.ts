import { Schema } from "@workshop/core";
import { details } from "./protocol";
export const startup = Schema.object({ query: Schema.string().max(4096) });
export const submission = Schema.object({
  id: Schema.number().min(1),
  document: Schema.object({
    path: Schema.string().max(8192),
    text: Schema.string(),
    metadata: Schema.object({
      tags: Schema.array(Schema.string()),
      properties: Schema.record(Schema.unknown()),
    }).optional(),
    kind: Schema.union(["markdown", "canvas", "base", "file"]).optional(),
  }),
});
const ready = Schema.object({
  type: Schema.union(["ready"]),
  files: Schema.boolean(),
  content: Schema.boolean(),
  metadata: Schema.boolean(),
});
const failed = Schema.object({
  type: Schema.union(["error"]),
  message: Schema.string(),
});
/** A hit's rows are found in the worker, since they run user regexes. */
const matched = Schema.object({
  type: Schema.union(["result"]),
  id: Schema.number().min(1),
  matched: Schema.boolean(),
  /** A tag row needs the note's text: send the document again with it. */
  needsText: Schema.boolean().optional(),
  details: details.optional(),
});
const rejected = Schema.object({
  type: Schema.union(["rejected"]),
  id: Schema.number().min(1),
  message: Schema.string(),
});
export function workerReply(value: unknown) {
  if (!value || typeof value !== "object" || !("type" in value)) {
    throw new Error("Invalid search reply");
  }
  switch (value.type) {
    case "ready":
      return ready.parse(value);
    case "error":
      return failed.parse(value);
    case "result":
      return matched.parse(value);
    case "rejected":
      return rejected.parse(value);
    default:
      throw new Error("Invalid search reply type");
  }
}
