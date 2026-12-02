import { ZOOM_DEFAULT, clampZoom } from "./zoom";

export type ZoomListener = (percent: number) => void;

/**
 * The zooms a note's diagrams or images hold while it is open, by key: a
 * diagram's source text, an image's file. It lives in the plugin that owns
 * it, in the webview's memory only, so a zoom ends with the note and is
 * never written to the file or to VS Code's state.
 *
 * A key nobody zoomed has the default. Resetting forgets the key's zoom, so
 * it follows the default again, including a later change of it. Anything
 * drawn for a key (a block scrolled out and back, two diagrams with the same
 * source) listens, so every drawing of it shows the same zoom.
 */
export class ZoomStore {
  private readonly zooms = new Map<string, number>();
  private readonly listeners = new Map<string, Set<ZoomListener>>();

  constructor(private fallback: number = ZOOM_DEFAULT) {}

  /** The zoom a key shows now. */
  zoomOf(key: string): number {
    return this.zooms.get(key) ?? this.fallback;
  }

  set(key: string, percent: number): void {
    this.zooms.set(key, clampZoom(percent));
    this.notify(key);
  }

  /** Forget a key's zoom: back to the default. */
  reset(key: string): void {
    if (this.zooms.delete(key)) {
      this.notify(key);
    }
  }

  /** A new default reaches only the keys that were not zoomed. */
  setDefault(percent: number): void {
    const next = clampZoom(percent);
    if (next === this.fallback) {
      return;
    }
    this.fallback = next;
    for (const key of [...this.listeners.keys()]) {
      if (!this.zooms.has(key)) {
        this.notify(key);
      }
    }
  }

  /** Tell `listener` each time the key's zoom changes; returns how to stop. */
  subscribe(key: string, listener: ZoomListener): () => void {
    let listening = this.listeners.get(key);
    if (!listening) {
      listening = new Set();
      this.listeners.set(key, listening);
    }
    listening.add(listener);
    return () => {
      listening.delete(listener);
      if (listening.size === 0 && this.listeners.get(key) === listening) {
        this.listeners.delete(key);
      }
    };
  }

  private notify(key: string): void {
    const percent = this.zoomOf(key);
    for (const listener of [...(this.listeners.get(key) ?? [])]) {
      listener(percent);
    }
  }
}
