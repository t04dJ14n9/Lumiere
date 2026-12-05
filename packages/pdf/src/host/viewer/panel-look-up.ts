import type { HostMessage } from "../../shared/messages";
import { Emitter } from "../events";

/**
 * One viewer's macOS Look Up: whether the plugin has it on there, and
 * whether the viewer runs on macOS. The extension host may be elsewhere (a
 * remote window), so the viewer says where it runs, in the `ready` that opens
 * each of its pages. That comes before the load the host answers it with, so
 * the plugin (told by `onDidReportClient`) has decided by the time
 * `rehydrateViewerChrome` re-sends the state to the new page.
 */
export class PanelLookUp {
  private enabled = false;
  private mac = false;
  private readonly reported = new Emitter<void>();
  /** Fires each time the viewer says whether it runs on macOS. */
  readonly onDidReportClient = this.reported.event;

  constructor(
    private readonly post: (message: HostMessage) => void,
    private readonly isLoading: () => boolean,
  ) {}

  /** Whether Look Up is on in the viewer (it is off until the plugin says). */
  get on(): boolean {
    return this.enabled;
  }

  /** Whether the viewer has said it runs on macOS. */
  get clientIsMac(): boolean {
    return this.mac;
  }

  /** The viewer's page opened and says where it runs. */
  reportClient(mac: boolean): void {
    this.mac = mac;
    this.reported.fire();
  }

  /** Turn Look Up on or off in the viewer. */
  set(enabled: boolean): void {
    this.enabled = enabled;
    this.post({ type: "lookUp", enabled });
  }

  /** Look up the word the viewer's context menu was opened on. */
  request(): void {
    if (this.enabled && !this.isLoading()) {
      this.post({ type: "lookUpRequest" });
    }
  }

  dispose(): void {
    this.reported.dispose();
  }
}
