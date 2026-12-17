import { protocol } from "../../plugins/graph/protocol";
import { isCurrentGeneration } from "../../plugins/graph/admission";
import type { GraphSnapshot } from "../../plugins/graph/snapshot";
import type { Endpoint } from "../../shared/rpc/endpoint";
import { serveViewSize } from "../ui/view-size";
import { mountCanvas, type GraphCanvas } from "./canvas";
import { mountChrome, type GraphChrome } from "./chrome";
import { graphLayout, pageEndpoint, report, type VsCodeApi } from "./page";
import { readPersisted } from "./persist";

/** The vault graph panel's page: the whole vault or one note's neighbourhood. */
export function startPanelGraph(app: HTMLElement, vscode: VsCodeApi): void {
  const persisted = readPersisted(vscode.getState());
  const { bar, canvasHost } = graphLayout(app);
  const chrome = mountChrome(bar, persisted);
  const canvas = mountCanvas(canvasHost, document.body.dataset.worker);
  for (const [id, point] of Object.entries(persisted.positions)) {
    canvas.positions().set(id, point);
  }
  canvas.restoreCamera(persisted.camera);
  const rpc = pageEndpoint(vscode);
  const persist = () => persistPanel(vscode, chrome, canvas);
  // Before `ready`, so the host can measure the page as soon as it knows it.
  serveViewSize(rpc, window);
  bindPanel({ rpc, chrome, canvas, persist });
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
  persist: () => void;
}): void {
  const { rpc, chrome, canvas, persist } = page;
  let applied = 0;
  let latest: GraphSnapshot | undefined;
  rpc.on(protocol, "snapshot", (snapshot) => {
    if (!isCurrentGeneration(applied, snapshot.generation)) {
      return;
    }
    applied = snapshot.generation;
    latest = snapshot;
    const drawn = canvas.apply(
      snapshot.nodes,
      snapshot.edges,
      canvas.positions(),
    );
    chrome.show(snapshot, drawn.needsRelayout);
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

function persistPanel(
  vscode: VsCodeApi,
  chrome: GraphChrome,
  canvas: GraphCanvas,
): void {
  const positions: Record<string, { x: number; y: number }> = {};
  for (const [id, point] of canvas.positions()) {
    positions[id] = point;
  }
  vscode.setState({
    ...chrome.view(),
    saved: true,
    camera: canvas.camera(),
    positions,
  });
}
