import { fitZoom, isUnzoomed } from "../../shared/zoom";
import type { ZoomStore } from "../../shared/zoom-store";
import {
  svgBaseWidth,
  zoomedWidth,
  type BaseWidth,
} from "../../shared/zoom-width";
import { bindZoom, type ZoomSurface } from "../../webview/ui/zoom-binding";
import { createZoomControls } from "../../webview/ui/zoom-controls";
import type { ZoomWheel } from "../../webview/ui/zoom-wheel";

export interface DiagramZoom {
  /** The fence the diagram is drawn in. */
  host: HTMLElement;
  /** The diagram's source: identical sources share a zoom. */
  source: string;
  store: ZoomStore;
  wheel: ZoomWheel;
  surface?: ZoomSurface;
  measure(): void;
  signal: AbortSignal;
}

/**
 * Zoom a drawn Mermaid diagram in the note: the buttons join Inspect, Copy
 * and Edit on the block, and Ctrl or Cmd with the wheel zooms it in place.
 * A zoom lasts for the note's session and belongs to the diagram's source
 * text, so editing the source starts it again at the default.
 */
export function bindDiagramZoom(options: DiagramZoom): void {
  const { host, source, store, signal } = options;
  const shell = host.closest<HTMLElement>(".hybrid-block, .md-inline-render");
  const surface = options.surface ?? diagramSurface(host);
  if (!surface || !shell) {
    return;
  }
  const controls = createZoomControls(host.ownerDocument, store.zoomOf(source));
  if (shell.classList.contains("hybrid-diagram")) {
    shell.classList.add("has-diagram-zoom");
    shell.append(controls.element);
  } else {
    controls.element.classList.add("nested-diagram-zoom");
    (
      host.previousElementSibling?.closest(".nested-diagram-inspect") ?? host
    ).before(controls.element);
  }
  const wheel = bindZoom({
    store,
    key: source,
    surface,
    controls,
    measure: options.measure,
    signal,
  });
  options.wheel.register(host, wheel, signal);
  signal.addEventListener(
    "abort",
    () => {
      controls.element.remove();
      shell.classList.remove("has-diagram-zoom");
    },
    { once: true },
  );
}

export function diagramSurface(host: HTMLElement): ZoomSurface | undefined {
  const svg = host.querySelector("svg");
  const base = svg && svgBaseWidth(svgSize(svg));
  return svg && base ? svgSurface(svg, host, base) : undefined;
}

function svgSize(svg: SVGElement) {
  return {
    width: svg.getAttribute("width"),
    maxWidth: svg.style.maxWidth,
    viewBox: svg.getAttribute("viewBox"),
  };
}

/**
 * The width is set, and the `max-width` Mermaid sets with `width="100%"` is
 * lifted, only while the zoom is not 100 %. Going back puts both as they were.
 */
function svgSurface(
  svg: SVGElement,
  host: HTMLElement,
  base: BaseWidth,
): ZoomSurface {
  const original = { width: svg.style.width, maxWidth: svg.style.maxWidth };
  let isDrawn = false;
  return {
    element: svg,
    scroller: host,
    apply(percent) {
      if (isUnzoomed(percent)) {
        if (isDrawn) {
          svg.style.width = original.width;
          svg.style.maxWidth = original.maxWidth;
          isDrawn = false;
        }
        return;
      }
      svg.style.width = zoomedWidth(base, percent);
      svg.style.maxWidth = "none";
      isDrawn = true;
    },
    fit: () => fitZoom(base.px, host.clientWidth),
  };
}
