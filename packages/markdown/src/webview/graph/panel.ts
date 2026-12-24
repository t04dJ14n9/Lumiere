import { protocol } from "../../plugins/graph/protocol";
import { unpackDrawing } from "../../plugins/graph/columns";
import { isCurrentGeneration } from "../../plugins/graph/admission";
import type { GraphSnapshot } from "../../plugins/graph/snapshot";
import type { Endpoint } from "../../shared/rpc/endpoint";
import { serveViewSize } from "../ui/view-size";
import { mountCanvas, type GraphCanvas } from "./canvas";
import { mountChrome, type GraphChrome } from "./chrome";
import { graphLayout, pageEndpoint, report, type VsCodeApi } from "./page";
import {
  carryPositions,
  newRenames,
  readPersisted,
  rememberPositions,
} from "./persist";

const CAMERA_REST_MS = 300;

/** The vault graph panel's page: the whole vault or one note's neighbourhood. */
export function startPanelGraph(app: HTMLElement, vscode: VsCodeApi): void {
  const persisted = readPersisted(vscode.getState());
  const { bar, canvasHost } = graphLayout(app);
  const chrome = mountChrome(bar, persisted);
  const canvas = mountCanvas(canvasHost, document.body.dataset.worker);
  const laidOut = new Map(Object.entries(persisted.positions));
  canvas.restoreCamera(persisted.camera);
  const rpc = pageEndpoint(vscode);
  // A page restored in the middle of a layout finishes it.
  let isSettled = persisted.settled || laidOut.size === 0;
  const unfinished = !isSettled;
  const renames = { through: persisted.renamedThrough };
  const persist = () => {
    rememberPositions(laidOut, canvas.positions());
    persistPanel({
      vscode,
      chrome,
      canvas,
      laidOut,
      settled: isSettled,
      renamedThrough: renames.through,
    });
  };
  canvas.onLayout((running) => {
    isSettled = !running;
    persist();
  });
  // Before `ready`, so the host can measure the page as soon as it knows it.
  serveViewSize(rpc, window);
  bindPanel({ rpc, chrome, canvas, laidOut, persist, unfinished, renames });
  window.addEventListener("pagehide", () => canvas.destroy());

  void rpc
    .call(protocol, "ready", {
      ...chrome.view(),
      saved: persisted.saved,
    })
    .catch(report);
}

interface PanelPage {
  rpc: Endpoint;
  chrome: GraphChrome;
  canvas: GraphCanvas;
  /** Every note's last position, drawn now or hidden by a filter. */
  laidOut: Map<string, { x: number; y: number }>;
  persist: () => void;
  /** The restored positions are from a layout that did not finish. */
  unfinished: boolean;
  /** The number of the last rename applied to `laidOut`. */
  renames: { through: number };
}

/** What the page has drawn, and whether the reader has since changed the view. */
interface Drawing {
  latest: GraphSnapshot | undefined;
  /** The next drawing is fitted to the view the reader chose. */
  isViewChanged: boolean;
}

function bindPanel(page: PanelPage): void {
  const { rpc, chrome, canvas, persist } = page;
  const drawing: Drawing = { latest: undefined, isViewChanged: false };
  bindSnapshots(page, drawing);
  rpc.on(protocol, "stopLayout", () => canvas.stop());
  chrome.onChange(() => {
    drawing.isViewChanged = true;
    persist();
    void rpc
      .call(protocol, "view", {
        ...chrome.view(),
        saved: true,
      })
      .catch(report);
  });
  chrome.onRelayout(() => canvas.relayout());
  canvas.onOpen((nodeId, newTab) => {
    const { latest } = drawing;
    if (!latest?.scopeId) {
      return;
    }
    void rpc
      .call(protocol, "open", {
        scopeId: latest.scopeId,
        nodeId,
        generation: latest.generation,
        newTab,
      })
      .catch(report);
  });
  persistAtRest(canvas, persist);
}

function bindSnapshots(page: PanelPage, drawing: Drawing): void {
  const { rpc, chrome, canvas, laidOut, persist } = page;
  let applied = 0;
  rpc.on(protocol, "snapshot", (snapshot) => {
    if (!isCurrentGeneration(applied, snapshot.generation)) {
      return;
    }
    applied = snapshot.generation;
    // Another vault can reuse the same paths: its notes start afresh.
    const previous = drawing.latest;
    const isOtherVault =
      previous !== undefined && previous.scopeId !== snapshot.scopeId;
    drawing.latest = snapshot;
    if (isOtherVault) {
      laidOut.clear();
    } else {
      rememberPositions(laidOut, canvas.positions());
    }
    const { nodes, edges } = unpackDrawing(snapshot);
    const { renamed = [], renamedThrough = page.renames.through } = snapshot;
    const unapplied = newRenames(renamed, renamedThrough, page.renames.through);
    page.renames.through = renamedThrough;
    carryPositions(laidOut, nodes, unapplied);
    // A change in the vault leaves the drawing where it is on screen.
    const keepView =
      !drawing.isViewChanged &&
      !isOtherVault &&
      previous?.completeness === "ready";
    drawing.isViewChanged = false;
    const drawn = canvas.apply(nodes, edges, laidOut, { keepView });
    if (isOtherVault || (page.unfinished && previous === undefined)) {
      canvas.relayout();
    }
    // Another vault was just laid out, so there is no old layout to mention.
    chrome.show(snapshot, drawn.needsRelayout && !isOtherVault);
    persist();
  });
}

/**
 * The camera moves with every frame of a pan, and saving serialises every
 * position: save once it rests.
 */
function persistAtRest(canvas: GraphCanvas, persist: () => void): void {
  let resting: ReturnType<typeof setTimeout> | undefined;
  canvas.onCamera(() => {
    clearTimeout(resting);
    resting = setTimeout(persist, CAMERA_REST_MS);
  });
}

function persistPanel(page: {
  vscode: VsCodeApi;
  chrome: GraphChrome;
  canvas: GraphCanvas;
  laidOut: ReadonlyMap<string, { x: number; y: number }>;
  settled: boolean;
  renamedThrough: number;
}): void {
  const { vscode, chrome, canvas, laidOut, settled, renamedThrough } = page;
  vscode.setState({
    ...chrome.view(),
    saved: true,
    settled,
    renamedThrough,
    camera: canvas.camera(),
    positions: Object.fromEntries(laidOut),
  });
}
