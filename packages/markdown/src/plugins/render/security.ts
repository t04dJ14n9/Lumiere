/**
 * Puts sanitized HTML into `container` with its remote content already
 * constrained. An iframe in the page starts loading as soon as it is
 * inserted, and a `sandbox` set afterwards applies only to its next load,
 * so the HTML is parsed in an inert template, where nothing loads, and
 * constrained there before it goes in. (Remote images of an untrusted
 * workspace likewise never start a request.)
 */
export function insertRenderedHtml(
  container: HTMLElement,
  html: string,
  trusted: boolean,
): void {
  const template = container.ownerDocument.createElement("template");
  template.innerHTML = html;
  constrainRemoteContent(template.content, trusted);
  container.replaceChildren(template.content);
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
    const candidates = (media.getAttribute("srcset") ?? "").split(",");
    if (candidates.some(isRemote)) {
      media.removeAttribute("srcset");
    }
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
    // CSS escapes can spell any URL. Ordinary inline layout and colours stay.
    const style = element.getAttribute("style") ?? "";
    if (/https?:|\/\/|\\/i.test(style)) {
      element.removeAttribute("style");
    }
  }
}

function isRemote(value: string): boolean {
  return /^(?:https?:|[\\/]{2})/i.test(
    value.replace(/[\t\r\n]/g, "").trimStart(),
  );
}
