import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";

const baseNoteEntrySchema = Schema.object({
  path: Schema.string(),
  basename: Schema.string(),
  extension: Schema.string(),
  mtime: Schema.number(),
  size: Schema.number(),
  frontmatter: Schema.record(Schema.unknown()).optional(),
  tags: Schema.array(Schema.string()),
  links: Schema.array(Schema.string()),
  resolved: Schema.array(Schema.string()).optional(),
  embeds: Schema.array(Schema.string()),
  backlinks: Schema.array(Schema.string()),
});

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
