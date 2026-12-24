import { isCurrentGeneration } from "../../plugins/graph/admission";
import { DEFAULT_DEPTH } from "../../plugins/graph/depth";
import { defaultLocalOptions } from "../../plugins/graph/local-options";
import { localProtocol } from "../../plugins/graph/local-protocol";
import type { LocalSnapshot } from "../../plugins/graph/local-snapshot";
import type { Endpoint } from "../../shared/rpc/endpoint";
import { mountCanvas, type GraphCanvas } from "./canvas";
import { mountLocalChrome, type LocalChrome } from "./local-chrome";
import { drawingKey } from "./local-layout";
import { readLocalState } from "./local-persist";
import { graphLayout, pageEndpoint, report, type VsCodeApi } from "./page";

/** The Local graph pane's page: the host draws, the page lays out and keeps its Filters. */
export function startLocalGraph(app: HTMLElement, vscode: VsCodeApi): void {
  const saved = readLocalState(vscode.getState());
  const { bar, canvasHost } = graphLayout(app);
  const chrome = mountLocalChrome(
    bar,
    saved.options ?? defaultLocalOptions(DEFAULT_DEPTH),
    saved.filtersOpen,
  );
  const canvas = mountCanvas(canvasHost, document.body.dataset.worker);
  canvas.restoreCamera(saved.camera);
  const rpc = pageEndpoint(vscode);
  let hasOptions = saved.options !== undefined;
  const persist = () =>
    vscode.setState({
      ...(hasOptions ? { options: chrome.options() } : {}),
      filtersOpen: chrome.isOpen(),
      camera: canvas.camera(),
    });
  // A choice made before the host answers `ready` was sent after it, so the
  // host already draws with it: the answer must not put the old one back.
  let isEdited = false;
  chrome.onEdit(() => {
    isEdited = true;
  });
  bindLocal({ rpc, chrome, canvas, persist });
  window.addEventListener("pagehide", () => canvas.destroy());

  void rpc
    .call(localProtocol, "ready", saved.options ? { saved: saved.options } : {})
    .then(({ options }) => {
      hasOptions = true;
      if (!isEdited) {
        chrome.set(options);
      }
      persist();
    })
    .catch(report);
}

function bindLocal(page: {
  rpc: Endpoint;
  chrome: LocalChrome;
  canvas: GraphCanvas;
  persist: () => void;
}): void {
  const { rpc, chrome, canvas, persist } = page;
  let applied = 0;
  let latest: LocalSnapshot | undefined;
  rpc.on(localProtocol, "snapshot", (snapshot) => {
    if (!isCurrentGeneration(applied, snapshot.generation)) {
      return;
    }
    applied = snapshot.generation;
    const previous = latest;
    latest = snapshot;
    chrome.show(snapshot);
    if (previous && drawingKey(previous) === drawingKey(snapshot)) {
      return;
    }
    const nodes = snapshot.nodes.map((node) => ({
      ...node,
      missing: node.kind === "unresolved",
    }));
    canvas.apply(nodes, snapshot.edges, canvas.positions());
    // Applying stops the layout. The canvas starts a first drawing's itself;
    // a local graph is small, so any later change is laid out again at once.
    if (previous && previous.nodes.length > 0) {
      canvas.relayout();
    }
  });
  rpc.on(localProtocol, "stopLayout", () => canvas.stop());
  chrome.onChange(() => {
    persist();
    void rpc.call(localProtocol, "options", chrome.options()).catch(report);
  });
  chrome.onToggle(persist);
  canvas.onOpen((nodeId, newTab) => {
    if (!latest?.scopeId) {
      return;
    }
    void rpc
      .call(localProtocol, "open", {
        scopeId: latest.scopeId,
        nodeId,
        generation: latest.generation,
        newTab,
      })
      .catch(report);
  });
  canvas.onCamera(() => persist());
}
