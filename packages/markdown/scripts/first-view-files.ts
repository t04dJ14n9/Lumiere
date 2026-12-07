// Prints, as JSON, the files the first view of a note without frontmatter
// hints: from the chunk lists of one build (webview/feature-chunks.json, the
// path given), which scripts/merge-first-view.mjs folds into one file.
// Usage: node --import tsx scripts/first-view-files.ts <feature-chunks.json>
import { readFileSync } from "node:fs";
import { firstViewPreloadOf } from "../src/host/feature-chunks";
import type { FeatureChunks } from "../src/shared/first-view";

const chunks = JSON.parse(
  readFileSync(process.argv[2]!, "utf8"),
) as FeatureChunks;
const { files, withFrontmatter } = firstViewPreloadOf(chunks);
console.log(
  JSON.stringify(files.filter((file) => !withFrontmatter.includes(file))),
);
