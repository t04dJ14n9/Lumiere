import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
import { LOCAL_MAX_EDGES, LOCAL_MAX_NODES } from "./admission";
import { MAX_SEARCH_LENGTH } from "./local-options";

const options = Schema.object({
  depth: Schema.number(),
  incoming: Schema.boolean(),
  outgoing: Schema.boolean(),
  neighbors: Schema.boolean(),
  search: Schema.string().max(MAX_SEARCH_LENGTH),
  tags: Schema.boolean(),
  attachments: Schema.boolean(),
  existingOnly: Schema.boolean(),
  orphans: Schema.boolean(),
});

const node = Schema.object({
  id: Schema.string().max(1100),
  title: Schema.string().max(500),
  kind: Schema.union(["note", "attachment", "tag", "unresolved"]),
  color: Schema.string().max(16),
  focus: Schema.boolean(),
  /** Its metadata is not parsed yet. */
  indexing: Schema.boolean(),
  /** It links itself, which counts to its size. */
  selfLinked: Schema.boolean().optional(),
});

const edge = Schema.object({
  id: Schema.string().max(2300),
  source: Schema.string().max(1100),
  target: Schema.string().max(1100),
  count: Schema.number(),
});

export const localSnapshot = Schema.object({
  /** The vault's root, which a click names back. Empty with nothing drawn. */
  scopeId: Schema.string().max(2048),
  generation: Schema.number(),
  focusId: Schema.string().max(1100).optional(),
  completeness: Schema.union(["ready", "indexing"]),
  /** Why nothing, or not everything, is drawn. */
  reason: Schema.string().max(500).optional(),
  nodes: Schema.array(node).max(LOCAL_MAX_NODES),
  edges: Schema.array(edge).max(LOCAL_MAX_EDGES),
});

/** The Local graph pane's page and the host. The host decides what is drawn; the page owns only its controls. */
export const localProtocol = defineProtocol("localGraph", {
  requests: {
    ready: {
      /** What the page saved last time, when it has anything. */
      params: Schema.object({ saved: options.optional() }),
      result: Schema.object({ options }),
    },
    options: {
      params: options,
      result: Schema.object({}),
    },
    open: {
      params: Schema.object({
        scopeId: Schema.string().max(2048),
        nodeId: Schema.string().max(1100),
        generation: Schema.number(),
        newTab: Schema.boolean().optional(),
      }),
      result: Schema.object({}),
    },
  },
  notifications: {
    snapshot: localSnapshot,
    stopLayout: Schema.object({}),
  },
});
