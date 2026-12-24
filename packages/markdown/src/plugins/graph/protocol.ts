import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
import { HARD_MAX_EDGES, HARD_MAX_NODES } from "./admission";

/** Two for each rename: the last thousand are remembered. */
export const MAX_RENAMED = 2000;

const count = Schema.number();

/** `Columns` (columns.ts): an object per dot costs too much at 10,000. */
const nodes = Schema.object({
  ids: Schema.array(Schema.string().max(1040)).max(HARD_MAX_NODES),
  colors: Schema.array(Schema.string().max(16)).max(HARD_MAX_NODES),
  indexing: Schema.array(count).max(HARD_MAX_NODES),
  selfLinked: Schema.array(count).max(HARD_MAX_NODES),
  focus: count.optional(),
});

const filters = Schema.object({
  types: Schema.array(Schema.string().max(200)).max(50),
  tags: Schema.array(Schema.string().max(200)).max(50),
  folders: Schema.array(Schema.string().max(500)).max(50),
  text: Schema.string().max(200),
  existingOnly: Schema.boolean(),
  showOrphans: Schema.boolean(),
});

export const snapshot = Schema.object({
  scopeId: Schema.string().max(2048),
  generation: Schema.number(),
  completeness: Schema.union(["ready", "partial", "indexing"]),
  scopeName: Schema.string().max(500),
  scopePath: Schema.string().max(1024),
  mode: Schema.union(["global", "local"]),
  depth: Schema.number(),
  colorBy: Schema.union(["type", "folder", "tag"]),
  focusExcluded: Schema.boolean(),
  reason: Schema.string().max(500).optional(),
  nodes,
  edges: Schema.array(count).max(3 * HARD_MAX_EDGES),
  legend: Schema.array(
    Schema.object({
      key: Schema.string().max(200),
      color: Schema.string().max(16),
      count: Schema.number(),
    }),
  ).max(40),
  /** Notes renamed while this panel was open: old path, new path, in turn. */
  renamed: Schema.array(Schema.string().max(1024)).max(MAX_RENAMED).optional(),
  /**
   * The number of the last of those renames, so a page applies each one once
   * though every drawing repeats them.
   */
  renamedThrough: Schema.number().optional(),
  facets: Schema.object({
    types: Schema.array(Schema.string().max(200)).max(50),
    tags: Schema.array(Schema.string().max(200)).max(50),
    folders: Schema.array(Schema.string().max(500)).max(50),
  }),
});

const viewState = Schema.object({
  mode: Schema.union(["global", "local"]),
  depth: Schema.number(),
  colorBy: Schema.union(["type", "folder", "tag"]),
  filters,
  /** True when the webview is restoring a view the user already chose. */
  saved: Schema.boolean(),
});

export const protocol = defineProtocol("graph", {
  requests: {
    open: {
      params: Schema.object({
        scopeId: Schema.string().max(2048),
        nodeId: Schema.string().max(1024),
        generation: Schema.number(),
        newTab: Schema.boolean().optional(),
      }),
      result: Schema.object({}),
    },
    view: {
      params: viewState,
      result: Schema.object({}),
    },
    ready: {
      params: viewState,
      result: Schema.object({}),
    },
  },
  notifications: {
    snapshot,
    stopLayout: Schema.object({}),
  },
});
