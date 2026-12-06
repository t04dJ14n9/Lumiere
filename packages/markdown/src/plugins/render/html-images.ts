import { isExternalLink } from "../../shared/vault-path";

/**
 * Raw HTML that names a file by path, as a README centres its figures
 * (`<p align="center"><img src="figures/a.png"></p>`), would ask for it at
 * the page's own address, where no vault file is, and show it broken. This
 * runs in the inert template, so that request never starts, and leaves each
 * path for Embeds to resolve from the note's folder:
 *
 * - an `<img>` becomes the placeholder a Markdown image renders as
 *   (`data-resource`, markdown/html/images.ts);
 * - a `<video>`, `<audio>` or `<source>` `src`, and a `<video>` `poster`,
 *   move to `data-resource-src` and `data-resource-poster`, so the
 *   author's element, its controls included, stays as written
 *   (embeds/html-media.ts).
 *
 * A `srcset` that names a file is dropped, as is a `<picture>` source that
 * does: the browser would pick from it before the resolved `src`. The note's
 * own `data-resource-src` or `data-resource-poster` is dropped first: only
 * Render sets them.
 */
export function deferHtmlPathsToResources(content: ParentNode): void {
  for (const element of content.querySelectorAll(
    "[data-resource-src], [data-resource-poster]",
  )) {
    element.removeAttribute("data-resource-src");
    element.removeAttribute("data-resource-poster");
  }
  for (const source of content.querySelectorAll("picture > source[srcset]")) {
    if (srcsetNamesFile(source.getAttribute("srcset") ?? "")) {
      source.remove();
    }
  }
  for (const image of content.querySelectorAll("img[src], img[srcset]")) {
    deferImage(image);
  }
  for (const media of content.querySelectorAll(
    "video[src], audio[src], source[src]",
  )) {
    deferAttribute(media, "src");
  }
  for (const video of content.querySelectorAll("video[poster]")) {
    deferAttribute(video, "poster");
  }
}

function deferImage(image: Element): void {
  const srcset = image.getAttribute("srcset");
  if (srcset !== null && srcsetNamesFile(srcset)) {
    image.removeAttribute("srcset");
    image.removeAttribute("sizes");
    if (!image.hasAttribute("src")) {
      image.setAttribute("src", srcsetUrls(srcset)[0] ?? "");
    }
  }
  const src = image.getAttribute("src")?.trim() ?? "";
  if (namesFile(src)) {
    image.setAttribute("data-resource", src);
    image.removeAttribute("src");
    dropPictureSources(image);
  }
}

/**
 * Embeds wraps a resolved image for its controls, and an image no longer
 * directly in its `<picture>` never uses the picture's sources: drop them,
 * so what shows is the image, as written.
 */
function dropPictureSources(image: Element): void {
  const picture = image.parentElement;
  if (picture?.localName !== "picture") {
    return;
  }
  for (const source of picture.querySelectorAll(":scope > source")) {
    source.remove();
  }
}

function deferAttribute(element: Element, attribute: "src" | "poster"): void {
  const path = element.getAttribute(attribute)?.trim() ?? "";
  if (namesFile(path)) {
    element.setAttribute(`data-resource-${attribute}`, path);
    element.removeAttribute(attribute);
  }
}

function srcsetNamesFile(srcset: string): boolean {
  return srcsetUrls(srcset).some(namesFile);
}

/**
 * The candidate URLs of a `srcset`. A URL runs to the next whitespace (a
 * `data:` URL's own comma included); a comma right after it ends it.
 */
function srcsetUrls(srcset: string): string[] {
  return [...srcset.matchAll(/(?:^|,)\s*(\S+)/g)]
    .map((match) => match[1]!.replace(/,+$/, ""))
    .filter((url) => url !== "");
}

/** A path, not an address (`https:`, `data:`, `//host/`) or an in-note `#id`. */
function namesFile(src: string): boolean {
  return (
    src !== "" &&
    !isExternalLink(src) &&
    !src.startsWith("//") &&
    !src.startsWith("#")
  );
}
