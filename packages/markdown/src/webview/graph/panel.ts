import { protocol } from "../../plugins/graph/protocol";
import { isCurrentGeneration } from "../../plugins/graph/admission";
import type { GraphSnapshot } from "../../plugins/graph/snapshot";
import type { Endpoint } from "../../shared/rpc/endpoint";
import { serveViewSize } from "../ui/view-size";
import { mountCanvas, type GraphCanvas } from "./canvas";
import { mountChrome, type GraphChrome } from "./chrome";
import { graphLayout, pageEndpoint, report, type VsCodeApi } from "./page";
import { readPersisted, rememberPositions } from "./persist";

/** The vault graph panel's page: the whole vault or one note's neighbourhood. */
export function startPanelGraph(app: HTMLElement, vscode: VsCodeApi): void {
  const persisted = readPersisted(vscode.getState());
  const { bar, canvasHost } = graphLayout(app);
  const chrome = mountChrome(bar, persisted);
  const canvas = mountCanvas(canvasHost, document.body.dataset.worker);
  const laidOut = new Map(Object.entries(persisted.positions));
  canvas.restoreCamera(persisted.camera);
  const rpc = pageEndpoint(vscode);
  const persist = () => {
    rememberPositions(laidOut, canvas.positions());
    persistPanel({ vscode, chrome, canvas, laidOut });
  };
  // Before `ready`, so the host can measure the page as soon as it knows it.
  serveViewSize(rpc, window);
  bindPanel({ rpc, chrome, canvas, laidOut, persist });
  window.addEventListener("pagehide", () => canvas.destroy());

  void rpc
    .call(protocol, "ready", {
      ...chrome.view(),
      relayout: false,
      saved: persisted.saved,
    })
    .catch(report);
}

function bindPanel(page: {
  rpc: Endpoint;
  chrome: GraphChrome;
  canvas: GraphCanvas;
  /** Every note's last position, drawn now or hidden by a filter. */
  laidOut: Map<string, { x: number; y: number }>;
  persist: () => void;
}): void {
  const { rpc, chrome, canvas, laidOut, persist } = page;
  let applied = 0;
  let latest: GraphSnapshot | undefined;
  rpc.on(protocol, "snapshot", (snapshot) => {
    if (!isCurrentGeneration(applied, snapshot.generation)) {
      return;
    }
    applied = snapshot.generation;
    // Another vault can reuse the same paths: its notes start afresh.
    const isOtherVault =
      latest !== undefined && latest.scopeId !== snapshot.scopeId;
    latest = snapshot;
    if (isOtherVault) {
      laidOut.clear();
    } else {
      rememberPositions(laidOut, canvas.positions());
    }
    const drawn = canvas.apply(snapshot.nodes, snapshot.edges, laidOut);
    if (isOtherVault) {
      canvas.relayout();
    }
    // Another vault was just laid out, so there is no old layout to mention.
    chrome.show(snapshot, drawn.needsRelayout && !isOtherVault);
    persist();
  });
  rpc.on(protocol, "stopLayout", () => canvas.stop());
  chrome.onChange(() => {
    persist();
    void rpc
      .call(protocol, "view", {
        ...chrome.view(),
        relayout: false,
        saved: true,
      })
      .catch(report);
  });
  chrome.onRelayout(() => canvas.relayout());
  canvas.onOpen((nodeId) => {
    if (!latest?.scopeId) {
      return;
    }
    void rpc
      .call(protocol, "open", {
        scopeId: latest.scopeId,
        nodeId,
        generation: latest.generation,
      })
      .catch(report);
  });
  canvas.onCamera(() => persist());
}

function persistPanel(page: {
  vscode: VsCodeApi;
  chrome: GraphChrome;
  canvas: GraphCanvas;
  laidOut: ReadonlyMap<string, { x: number; y: number }>;
}): void {
  const { vscode, chrome, canvas, laidOut } = page;
  vscode.setState({
    ...chrome.view(),
    saved: true,
    camera: canvas.camera(),
    positions: Object.fromEntries(laidOut),
  });
}
