import { firstViewPreloadOf } from "../src/host/feature-chunks";
import type { FeatureChunks } from "../src/shared/first-view";

/** The default plain-note hints, including editor.js, as paths under dist. */
export function firstViewFiles(chunks: FeatureChunks): string[] {
  const { files, withFrontmatter } = firstViewPreloadOf(chunks);
  return files.filter((file) => !withFrontmatter.includes(file));
}
