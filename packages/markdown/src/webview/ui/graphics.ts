import createDOMPurify, {
  type Config,
  type UponSanitizeAttributeHook,
  type UponSanitizeElementHook,
} from "dompurify";

const purifiers = new WeakMap<
  Window & typeof globalThis,
  ReturnType<typeof createDOMPurify>
>();

function getPurifier(
  win: Window & typeof globalThis,
): ReturnType<typeof createDOMPurify> {
  let instance = purifiers.get(win);
  if (!instance) {
    instance = createDOMPurify(win);
    purifiers.set(win, instance);
  }
  return instance;
}

export interface SanitizeGraphicsOptions {
  /**
   * Mermaid renders labels inside SVG `<foreignObject>`: all of them once the
   * vault is trusted (`htmlLabels: true`), and some diagram types' always. Without `HTML_INTEGRATION_POINTS` and tag allowlisting,
   * DOMPurify strips those labels and leaves empty diagram boxes.
   */
  allowForeignObject?: boolean;
  /**
   * Keep MathML. Mermaid draws `$$...$$` in a label as KaTeX's MathML, on its
   * HTML-label path only, so a caller passes this for a Mermaid render of an
   * allowed vault and nothing else. DOMPurify's MathML profile has no `maction`,
   * `annotation-xml` or other element that can hold script or HTML, and the
   * ordinary URL and event-attribute checks apply to it.
   */
  allowMathMl?: boolean;
}

const BASE_FORBID_TAGS = ["script", "iframe", "object", "embed", "form"];

export function graphicsSanitizerOptions(
  options: SanitizeGraphicsOptions = {},
): Config {
  const profiles = {
    html: true,
    svg: true,
    svgFilters: true,
    ...(options.allowMathMl ? { mathMl: true } : {}),
  };
  if (options.allowForeignObject) {
    return {
      USE_PROFILES: profiles,
      ADD_TAGS: ["mjx-container", "use", "foreignObject"],
      ADD_ATTR: ["xlink:href", "xmlns", "dominant-baseline"],
      HTML_INTEGRATION_POINTS: { foreignobject: true },
      FORBID_TAGS: [...BASE_FORBID_TAGS],
    };
  }
  return {
    USE_PROFILES: profiles,
    ADD_TAGS: ["mjx-container", "use"],
    ADD_ATTR: ["xlink:href"],
    FORBID_TAGS: [...BASE_FORBID_TAGS, "foreignObject"],
  };
}

/**
 * DOMPurify keeps a `<style>` inside MathML (in a text element, or as an
 * unknown one). KaTeX writes none, and the browser reads one there by other
 * rules than the sanitizer did, so it goes. A `<style>` outside math, such as
 * the SVG's own, is left as the plain path leaves it.
 */
const dropMathStyle: UponSanitizeElementHook = (node, data) => {
  if (data.tagName === "style" && node.parentElement?.closest("math")) {
    node.parentNode?.removeChild(node);
  }
};

const dropMathStyleAttribute: UponSanitizeAttributeHook = (element, data) => {
  if (data.attrName === "style" && element.closest("math")) {
    data.keepAttr = false;
  }
};

/** Generated graphics are still untrusted: strip active content and event attributes. */
export function sanitizeGraphics(
  html: string,
  options: SanitizeGraphicsOptions = {},
): string {
  const purifier = getPurifier(window);
  const config = graphicsSanitizerOptions(options);
  if (!options.allowMathMl) {
    return purifier.sanitize(html, config);
  }
  // The purifier is shared: the hook lives for this one synchronous call.
  purifier.addHook("uponSanitizeElement", dropMathStyle);
  purifier.addHook("uponSanitizeAttribute", dropMathStyleAttribute);
  try {
    return purifier.sanitize(html, config);
  } finally {
    purifier.removeHook("uponSanitizeAttribute", dropMathStyleAttribute);
    purifier.removeHook("uponSanitizeElement", dropMathStyle);
  }
}
