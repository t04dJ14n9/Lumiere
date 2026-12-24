import { Schema, ValidationError } from "@workshop/core";
import type { FileScope } from "../../markdown/bases/file-scope";
import { defineProtocol } from "../../shared/rpc/protocol";

const baseNoteEntrySchema = Schema.object({
  path: Schema.string(),
  basename: Schema.string(),
  extension: Schema.string(),
  mtime: Schema.number(),
  ctime: Schema.number(),
  size: Schema.number(),
  frontmatter: Schema.record(Schema.unknown()).optional(),
  tags: Schema.array(Schema.string()),
  links: Schema.array(Schema.string()),
  linkLabels: Schema.record(Schema.string()).optional(),
  resolved: Schema.array(Schema.string()).optional(),
  embeds: Schema.array(Schema.string()),
  backlinks: Schema.array(Schema.string()),
  excluded: Schema.boolean().optional(),
});

const fileColumnsSchema = Schema.object({
  paths: Schema.array(Schema.string()),
  sizes: Schema.array(Schema.number()),
  mtimes: Schema.array(Schema.number()),
  ctimes: Schema.array(Schema.number()),
  backlinks: Schema.record(Schema.array(Schema.string())),
  links: Schema.record(
    Schema.object({
      links: Schema.array(Schema.string()),
      linkLabels: Schema.record(Schema.string()).optional(),
      resolved: Schema.array(Schema.string()),
    }),
  ),
  excluded: Schema.array(Schema.string()),
});

/** A filter's groups nest; a scope deeper or wider than this is refused. */
const SCOPE_DEPTH = 32;
const SCOPE_WIDTH = 1024;

function readScope(value: unknown, path: string, depth = 0): FileScope {
  if (typeof value === "boolean") {
    return value;
  }
  const entries = Object.entries(
    typeof value === "object" && value !== null ? value : {},
  );
  const [key, item] = entries[0] ?? [];
  if (entries.length === 1 && depth < SCOPE_DEPTH) {
    if (key === "folder" && typeof item === "string") {
      return { folder: item };
    }
    if (key === "ext" && typeof item === "string") {
      return { ext: item };
    }
    if ((key === "any" || key === "all") && isScopeList(item)) {
      return readGroup(key, item, path, depth);
    }
  }
  throw new ValidationError(path, "expected a file scope");
}

function isScopeList(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length <= SCOPE_WIDTH;
}

function readGroup(
  key: "any" | "all",
  items: unknown[],
  path: string,
  depth: number,
): FileScope {
  const scopes = items.map((one) => readScope(one, path, depth + 1));
  return key === "any" ? { any: scopes } : { all: scopes };
}

const fileScopeSchema = new Schema<FileScope>(
  (value, path) => readScope(value, path),
  {},
);

export const protocol = defineProtocol("resources", {
  requests: {
    load: {
      params: Schema.object({
        target: Schema.string().max(8192),
        source: Schema.string().max(8192).optional(),
        syntax: Schema.union(["markdown", "wikilink"]).optional(),
        /** The version of the panel's base snapshot the page holds. */
        snapshot: Schema.number().optional(),
      }),
      result: Schema.object({
        kind: Schema.union([
          "note",
          "base",
          "image",
          "audio",
          "video",
          "pdf",
          "html",
          "file",
        ]),
        source: Schema.string(),
        url: Schema.string(),
        text: Schema.string().optional(),
        entries: Schema.array(baseNoteEntrySchema).optional(),
        thisEntry: baseNoteEntrySchema.optional(),
        snapshot: Schema.number().optional(),
        changed: Schema.array(baseNoteEntrySchema).optional(),
      }),
    },
    /**
     * A picture of the vault a `base` view shows on a row, as a cover or an
     * `image()` or `html()` value: `target`, a link or a path, as written in
     * the file at the vault path `note`.
     */
    picture: {
      params: Schema.object({
        target: Schema.string().max(8192),
        note: Schema.string().max(8192),
      }),
      result: Schema.object({
        kind: Schema.union(["image"]),
        source: Schema.string(),
        url: Schema.string(),
      }),
    },
    /**
     * The vault's files that are not notes, for a base that can list or look
     * up one (`scope`). `snapshot` is the version of that list the page holds.
     */
    baseFiles: {
      params: Schema.object({
        scope: fileScopeSchema,
        snapshot: Schema.number().optional(),
      }),
      result: Schema.object({
        snapshot: Schema.number(),
        files: fileColumnsSchema.optional(),
        changed: fileColumnsSchema.optional(),
      }),
    },
    /**
     * The panel's base snapshot for a `base` block in the note at `source`,
     * as `load` answers for a `.base` file, without the file.
     */
    bases: {
      params: Schema.object({
        source: Schema.string().max(8192).optional(),
        snapshot: Schema.number().optional(),
      }),
      result: Schema.object({
        snapshot: Schema.number(),
        entries: Schema.array(baseNoteEntrySchema).optional(),
        changed: Schema.array(baseNoteEntrySchema).optional(),
        thisEntry: baseNoteEntrySchema.optional(),
      }),
    },
  },
  notifications: {
    /**
     * Files the page could not load before are in the vault now: embeds
     * that said they could not be found load again.
     */
    found: Schema.object({}),
    /**
     * Files the page loaded were rewritten (on disk, or as unsaved text in
     * an editor), moved or removed: embeds showing them load them again.
     */
    changed: Schema.object({
      sources: Schema.array(Schema.string().max(8192)).max(1024),
    }),
  },
});
