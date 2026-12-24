import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
import { propertyKinds } from "../../markdown/properties/types";
const kind = Schema.union(propertyKinds);
/** The commands that refuse a note whose properties are not valid YAML. */
export const invalidYamlCommands = ["addProperty", "addAlias"] as const;
export type InvalidYamlCommand = (typeof invalidYamlCommands)[number];
export const types = Schema.record(kind);
const snippets = Schema.array(Schema.string().max(500_000)).max(200);
export const protocol = defineProtocol("properties", {
  requests: {
    types: { params: Schema.object({}), result: types },
    names: {
      params: Schema.object({}),
      result: Schema.array(Schema.string().max(255)).max(50_000),
    },
    values: {
      params: Schema.object({ key: Schema.string().max(255) }),
      result: Schema.array(Schema.string().max(8192)).max(50_000),
    },
    /** What empty properties take from the vault; never stored as types. */
    inferred: { params: Schema.object({}), result: types },
    collapsed: { params: Schema.object({}), result: Schema.boolean() },
    setCollapsed: {
      params: Schema.object({ collapsed: Schema.boolean() }),
      result: Schema.boolean(),
    },
    setType: {
      params: Schema.object({
        key: Schema.string().max(255),
        kind: kind.optional(),
      }),
      result: types,
    },
    snippets: {
      params: Schema.object({}),
      result: snippets,
    },
  },
  notifications: {
    types: types,
    inferred: types,
    collapsed: Schema.boolean(),
    snippets: snippets,
    /** From the editor: a command was refused, and the host says so to the user. */
    invalidYaml: Schema.object({ command: Schema.union(invalidYamlCommands) }),
  },
});
