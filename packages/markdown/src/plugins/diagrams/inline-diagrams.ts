import { isUnzoomed, ZOOM_DEFAULT } from "../../shared/zoom";
import { ZoomStore } from "../../shared/zoom-store";
import type { ZoomSurface } from "../../webview/ui/zoom-binding";
import { ZoomWheel } from "../../webview/ui/zoom-wheel";
import { invalidateWidgetHeight } from "../../webview/ui/widget-measure";
import { bindDiagramZoom, diagramSurface } from "./diagram-zoom";
import { DiagramRenderer, type DiagramDrawing } from "./renderer";

/** Reuse the renderer's live drawings. No second registration per fence, and
 * no onDrawn callback at the ordinary default until the reader uses zoom. */
export class InlineDiagrams extends DiagramRenderer {
  private defaultPercent?: number;
  private interaction?: { store: ZoomStore; wheel: ZoomWheel; stop(): void };
  private surfaces?: WeakMap<DiagramDrawing, ZoomSurface>;
  private bound?: WeakSet<DiagramDrawing>;

  setDefault(percent: number): void {
    if ((this.defaultPercent ?? ZOOM_DEFAULT) === percent) {
      return;
    }
    this.defaultPercent = percent;
    this.interaction?.store.setDefault(percent);
    this.watchDrawings();
    this.refresh();
  }

  prepare(shell: HTMLElement, root: HTMLElement): void {
    const host = shell.querySelector<HTMLElement>("pre[data-fence]");
    const drawing = host && this.drawings.get(host);
    if (!drawing || this.bound?.has(drawing)) {
      return;
    }
    const surface = this.surfaceOf(drawing);
    if (!surface) {
      return;
    }
    if (!this.interaction) {
      const wheel = new ZoomWheel();
      this.interaction = {
        store: new ZoomStore(this.defaultPercent),
        wheel,
        stop: wheel.listen(root),
      };
      this.watchDrawings();
    }
    (this.bound ??= new WeakSet()).add(drawing);
    const { fence, pass, signal } = drawing;
    bindDiagramZoom({
      ...this.interaction,
      host: fence.element,
      source: fence.source,
      signal,
      surface,
      measure: () => {
        pass.measure();
        this.refresh(fence.source);
      },
    });
    // At very narrow widths the newly mounted controls wrap in normal flow.
    invalidateWidgetHeight(fence.element);
    pass.measure();
  }

  override dispose(): void {
    this.interaction?.stop();
    super.dispose();
  }

  private watchDrawings(): void {
    this.onDrawn ??= (drawing) => this.paint(drawing);
  }

  private refresh(source?: string): void {
    for (const drawing of this.drawings.values()) {
      if ((!source || source === drawing.fence.source) && this.paint(drawing)) {
        invalidateWidgetHeight(drawing.fence.element);
        drawing.pass.measure();
      }
    }
  }

  /** Other copies of the source and non-100 defaults need only the SVG style;
   * their controls and wheel binding still wait for interaction. */
  private paint(drawing: DiagramDrawing): boolean {
    if (
      this.bound?.has(drawing) ||
      !drawing.fence.element.closest(".hybrid-diagram")
    ) {
      return false;
    }
    const percent =
      this.interaction?.store.zoomOf(drawing.fence.source) ??
      this.defaultPercent ??
      ZOOM_DEFAULT;
    const surface = isUnzoomed(percent)
      ? this.surfaces?.get(drawing)
      : this.surfaceOf(drawing);
    surface?.apply(percent, false);
    return !!surface;
  }

  private surfaceOf(drawing: DiagramDrawing): ZoomSurface | undefined {
    const existing = this.surfaces?.get(drawing);
    if (existing) {
      return existing;
    }
    const surface = diagramSurface(drawing.fence.element);
    if (surface) {
      (this.surfaces ??= new WeakMap()).set(drawing, surface);
    }
    return surface;
  }
}
