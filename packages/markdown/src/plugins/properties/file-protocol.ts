import { Schema, type Infer } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
import { propertyKinds } from "../../markdown/properties/types";
import {
  settablePropertyValue,
  type PropertyEdit,
} from "../../markdown/properties";

const kind = Schema.union(propertyKinds);
const types = Schema.record(kind);
const name = Schema.string().max(255);
/** The frontmatter block of the note, LF line ends, or "" when it has none. */
const header = Schema.string().max(1_000_000);
/** Which note a message is about: a number the host issued for it. */
const token = Schema.number();

/** What the File Properties view shows. */
export const target = Schema.object({
  token,
  /** The note's file name, for the view's empty and failure messages. */
  name: Schema.string().max(1024),
  header,
});

/**
 * A `PropertyEdit` on the wire, flattened: the schema checks the shape and
 * `propertyEditOf` checks that it is one of the edits and its values can be
 * written.
 */
const operation = Schema.object({
  type: Schema.union(["order", "merge", "set", "add", "rename", "remove"]),
  key: name.optional(),
  name: name.optional(),
  keys: Schema.array(name).max(10_000).optional(),
  value: Schema.unknown(),
  values: Schema.record(Schema.unknown()).optional(),
  yaml: Schema.string().max(500_000).optional(),
});

export type WireOperation = Infer<typeof operation>;

const action = Schema.union(["save", "undo", "redo"]);

export const protocol = defineProtocol("fileProperties", {
  requests: {
    /** A new page: answers with the note it shows and the vault's types. */
    ready: {
      params: Schema.object({}),
      result: Schema.object({ target: target.optional(), types }),
    },
    /**
     * Apply one edit to the note `token` names if its frontmatter still reads
     * `expected`. The answer is the frontmatter after it, or none when the
     * edit was refused.
     */
    edit: {
      params: Schema.object({
        token,
        expected: header,
        operation,
        displayed: Schema.array(name).max(10_000),
      }),
      result: Schema.object({ applied: Schema.boolean(), header }),
    },
    names: {
      params: Schema.object({ token }),
      result: Schema.array(name).max(50_000),
    },
    setType: {
      params: Schema.object({ token, key: name, kind: kind.optional() }),
      result: types,
    },
    /** Save, undo or redo the note, after the edits sent before it. */
    action: {
      params: Schema.object({ token, action }),
      result: Schema.boolean(),
    },
    /** Escape: back to the note's editor. */
    focusNote: { params: Schema.object({ token }), result: Schema.boolean() },
    openLink: {
      params: Schema.object({
        token,
        href: Schema.string().max(8192),
        wiki: Schema.boolean(),
        side: Schema.boolean(),
        tab: Schema.boolean(),
      }),
      result: Schema.boolean(),
    },
    copy: {
      params: Schema.object({ text: Schema.string().max(1_000_000) }),
      result: Schema.boolean(),
    },
    readClipboard: {
      params: Schema.object({}),
      result: Schema.string().max(1_000_000),
    },
    /**
     * Host to page: commit every draft, as a save does, and answer once the
     * edits are sent. False when a draft is invalid and stays a draft.
     */
    flush: { params: Schema.object({}), result: Schema.boolean() },
  },
  notifications: {
    /** Another note is in front, or none (no `target`). */
    target: Schema.object({ target: target.optional() }),
    /** The shown note's frontmatter changed outside the view. */
    header: Schema.object({ token, header }),
    types,
  },
});

/** The edit a wire operation names, or undefined when it names none. */
export function propertyEditOf(wire: WireOperation): PropertyEdit | undefined {
  switch (wire.type) {
    case "order":
      return wire.keys && { type: "order", keys: wire.keys };
    case "merge":
      return wire.values && settablePropertyValue(wire.values)
        ? { type: "merge", values: wire.values }
        : undefined;
    case "remove":
      return wire.keys && { type: "remove", keys: wire.keys };
    case "rename":
      return wire.key !== undefined && wire.name !== undefined
        ? { type: "rename", key: wire.key, name: wire.name }
        : undefined;
    case "add":
      return keyedEdit(wire, "add");
    case "set":
      return keyedEdit(wire, "set");
  }
}

function keyedEdit(
  wire: WireOperation,
  type: "add" | "set",
): PropertyEdit | undefined {
  if (wire.key === undefined) {
    return undefined;
  }
  if (wire.value === undefined) {
    return type === "add" ? { type, key: wire.key } : undefined;
  }
  if (!settablePropertyValue(wire.value)) {
    return undefined;
  }
  if (type === "add") {
    return { type, key: wire.key, value: wire.value };
  }
  return {
    type,
    key: wire.key,
    value: wire.value,
    ...(wire.yaml === undefined ? {} : { yaml: wire.yaml }),
  };
}

/** A `PropertyEdit` as the wire carries it. */
export function wireOperation(edit: PropertyEdit): WireOperation {
  return JSON.parse(JSON.stringify(edit)) as WireOperation;
}
