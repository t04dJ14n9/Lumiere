import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
export const config = Schema.object({
  rootMarkers: Schema.array(Schema.string())
    .default([".obsidian"])
    .description(
      "A folder containing one of these entries is a vault root; without one, the workspace folder is the vault.",
    ),
  excludedFiles: Schema.array(Schema.string())
    .default([])
    .description(
      "Obsidian's Excluded files, matched against a file's vault path: a case-insensitive path prefix such as `Archive/`, or a regular expression between slashes such as `/\\.excalidraw\\.md$/` (case-insensitive, matched anywhere in the path; start it with `^` to anchor it). Written here, an entry with `*`, `?` or `{}` is also a glob such as `**/*.canvas`; read from `.obsidian/app.json` it is plain text, as in Obsidian. Excluded files stay linkable but are left out of the quick switcher, suggestions, search, unlinked mentions and the graphs.",
    ),
  showUnsupportedFiles: Schema.boolean()
    .default(false)
    .description(
      "Obsidian's Show all file types: the quick switcher also finds files Obsidian cannot open (such as .csv or .zip), not only notes and the attachments it opens. Link suggestions already list every file, and the Explorer is VS Code's.",
    ),
});
export default defineManifest({
  id: "vault",
  title: "Vault",
  description: "Vault index: files, metadata, link resolution and backlinks.",
  kind: "core",
  defaultEnabled: true,
  surfaces: ["host"],
  capabilities: ["vaultIndex"],
  config,
} as const);
