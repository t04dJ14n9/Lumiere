import { deferHtmlPathsToResources } from "./html-images";
import { stripRemoteStyle } from "./remote-style";

/**
 * Puts sanitized HTML into `container` with its remote content already
 * constrained. An iframe in the page starts loading as soon as it is
 * inserted, and a `sandbox` set afterwards applies only to its next load,
 * so the HTML is parsed in an inert template, where nothing loads, and
 * constrained there before it goes in. (Remote images of an untrusted
 * workspace likewise never start a request, nor does a raw HTML image's or
 * media element's path, which Embeds resolves from the note: html-images.ts.)
 */
export function insertRenderedHtml(
  container: HTMLElement,
  html: string,
  trusted: boolean,
): void {
  const template = container.ownerDocument.createElement("template");
  template.innerHTML = html;
  constrainRemoteContent(template.content, trusted);
  deferHtmlPathsToResources(template.content);
  showAriaLabels(template.content);
  container.replaceChildren(template.content);
}

/**
 * As in Obsidian, an author's `aria-label` shows on hover. A button or field
 * is left alone: there it is the name of a control VSCodian drew.
 */
function showAriaLabels(container: ParentNode): void {
  const unnamed = "[aria-label]:not([title], button, input)";
  for (const element of container.querySelectorAll(unnamed)) {
    element.setAttribute("title", element.getAttribute("aria-label")!);
  }
}

/** Remote content follows host trust even after sanitization permits its tags. */
export function constrainRemoteContent(
  container: ParentNode,
  trusted: boolean,
): void {
  for (const frame of container.querySelectorAll("iframe")) {
    if (!trusted || !/^https:\/\//i.test(frame.getAttribute("src") ?? "")) {
      frame.remove();
    } else {
      frame.setAttribute(
        "sandbox",
        "allow-scripts allow-same-origin allow-presentation",
      );
      frame.loading = "lazy";
    }
  }
  if (trusted) {
    return;
  }
  stripRemoteMedia(container);
}

function stripRemoteMedia(container: ParentNode): void {
  for (const attribute of ["src", "poster", "background"]) {
    for (const media of container.querySelectorAll(`[${attribute}]`)) {
      if (isRemote(media.getAttribute(attribute) ?? "")) {
        media.removeAttribute(attribute);
      }
    }
  }
  for (const media of container.querySelectorAll("[srcset]")) {
    filterSourceSet(media);
  }
  for (const image of container.querySelectorAll(
    "svg image, svg use, svg feImage",
  )) {
    for (const attribute of ["href", "xlink:href"]) {
      if (isRemote(image.getAttribute(attribute) ?? "")) {
        image.removeAttribute(attribute);
      }
    }
  }
  for (const element of container.querySelectorAll("[style]")) {
    stripRemoteStyle(element);
  }
}

/** In srcset a URL ends at ASCII whitespace. Commas inside a URL are data. */
function filterSourceSet(media: Element): void {
  const value = media.getAttribute("srcset") ?? "";
  const urls = /[^,\t\n\f\r ][^\t\n\f\r ]*/g;
  const local: string[] = [];
  let removed = false;
  for (let match = urls.exec(value); match; match = urls.exec(value)) {
    const url = match[0];
    let candidate = url.replace(/,+$/, "");
    if (!url.endsWith(",")) {
      const comma = value.indexOf(",", urls.lastIndex);
      const end = comma < 0 ? value.length : comma;
      candidate += value.slice(urls.lastIndex, end).trimEnd();
      urls.lastIndex = end;
    }
    if (isRemote(url)) {
      removed = true;
    } else {
      local.push(candidate);
    }
  }
  if (removed && local.length) {
    media.setAttribute("srcset", local.join(", "));
  } else if (removed) {
    media.removeAttribute("srcset");
  }
}

function isRemote(value: string): boolean {
  return /^(?:https?:|[\\/]{2})/i.test(
    value.replace(/[\t\r\n]/g, "").trimStart(),
  );
}
