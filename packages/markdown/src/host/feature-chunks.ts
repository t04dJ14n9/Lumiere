import { readFileSync } from "node:fs";
import * as path from "node:path";
import type * as vscode from "vscode";
import { features } from "../plugins/catalog";
import {
  firstViewFiles,
  frontmatterOnlyFiles,
  type FeatureChunks,
} from "../shared/first-view";

/** The files the editor page hints (`PanelShell.preload`, `preloadWithFrontmatter`). */
export interface FirstViewPreload {
  readonly files: readonly string[];
  readonly withFrontmatter: readonly string[];
}

let cached: FirstViewPreload | undefined;

/**
 * What the editor page may fetch right after its entry, as paths under
 * dist/markdown: the entry itself, then the chunks of the first-view
 * features that are on by default (the build writes their lists to
 * webview/feature-chunks.json). Empty when the build has no such list, so the
 * page then just loads them as it needs them. `withFrontmatter` is the part
 * only a note with a frontmatter fence needs.
 */
export function firstViewPreload(extensionUri: vscode.Uri): FirstViewPreload {
  cached ??= readFirstViewPreload(extensionUri);
  return cached;
}

/** `firstViewPreload` without remembering the answer. */
export function readFirstViewPreload(
  extensionUri: Pick<vscode.Uri, "fsPath">,
): FirstViewPreload {
  try {
    const file = path.join(
      extensionUri.fsPath,
      "dist",
      "markdown",
      "webview",
      "feature-chunks.json",
    );
    return firstViewPreloadOf(
      JSON.parse(readFileSync(file, "utf8")) as FeatureChunks,
    );
  } catch {
    return { files: [], withFrontmatter: [] };
  }
}

/**
 * The hints for a build's chunk lists (webview/feature-chunks.json). The build
 * asks too, to fold the files every note's first view loads into one.
 */
export function firstViewPreloadOf(chunks: FeatureChunks): FirstViewPreload {
  const onByDefault = new Set(
    features
      .filter(
        (manifest) =>
          manifest.defaultEnabled && manifest.surfaces.includes("webview"),
      )
      .map((manifest) => manifest.id),
  );
  const isOn = (id: string) => onByDefault.has(id);
  return {
    files: ["webview/editor.js", ...firstViewFiles(chunks, isOn)],
    withFrontmatter: frontmatterOnlyFiles(chunks, isOn),
  };
}
