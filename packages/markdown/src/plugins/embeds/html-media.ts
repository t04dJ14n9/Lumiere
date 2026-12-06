import type { RenderPass } from "../render/api";
import type { Resources } from "../resources/api";
import { missingEmbedText, noteName } from "./missing";
import { vaultEmbedResource } from "./resource-cache";

/**
 * The attributes of raw HTML media whose path Render set aside
 * (`data-resource-src`, `data-resource-poster`: render/html-images.ts).
 */
const DEFERRED = ["src", "poster"] as const;

/** A selector for raw HTML media whose path waits to be resolved. */
export const HTML_MEDIA_PATH = DEFERRED.map(
  (attribute) => `[data-resource-${attribute}]`,
).join(", ");

/**
 * Give a raw `<video>`, `<audio>`, `<source>` or `<track>` the file its path
 * names, resolved from the note's folder as a Markdown embed is, on the
 * author's own element: its controls, size and other sources stay as
 * written. A path that does not resolve leaves the element empty, saying why
 * in its title.
 */
export function resolveHtmlMediaPaths(
  pass: RenderPass,
  resources: Resources,
): void {
  const elements = [...pass.container.querySelectorAll(HTML_MEDIA_PATH)];
  if (elements.length === 0) {
    return;
  }
  let isActive = true;
  pass.onDispose(() => {
    isActive = false;
  });
  for (const element of elements) {
    for (const attribute of DEFERRED) {
      const target = element.getAttribute(`data-resource-${attribute}`);
      if (target === null) {
        continue;
      }
      void Promise.resolve(
        vaultEmbedResource(resources, {
          target,
          documentUri: pass.documentUri,
          isWiki: false,
        }),
      ).then(
        (resource) => {
          if (isActive) {
            element.setAttribute(attribute, resource.url);
            reloadParentMedia(element);
          }
        },
        () => {
          if (isActive) {
            element.setAttribute(
              "title",
              missingEmbedText(target, { note: noteName(pass.documentUri) }),
            );
          }
        },
      );
    }
  }
}

/**
 * A `<source>` given its `src` after insertion is read only when its media
 * element loads again; a `<video>` or `<audio>` loads its own `src` when set.
 */
function reloadParentMedia(element: Element): void {
  if (element.localName !== "source") {
    return;
  }
  element.parentElement?.closest<HTMLMediaElement>("video, audio")?.load();
}
