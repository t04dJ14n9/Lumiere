/** The page's end of the layout worker: one run at a time, positions by place. */
import type { StartMessage } from "./layout-worker";
import {
  startLayoutWorker,
  stopLayoutWorker,
  type LayoutWorkerSession,
} from "./worker-boot";

export interface LayoutListener {
  /** x and y of each note, in the order they were sent. */
  moved(positions: Float32Array): void;
  /** The run used its whole budget. */
  settled(): void;
}

export interface LayoutRun {
  start(message: StartMessage): void;
  stop(): void;
}

export function layoutRun(
  scriptUrl: string | undefined,
  listener: LayoutListener,
): LayoutRun {
  let session: LayoutWorkerSession | undefined;
  let ticket = 0;
  const revoke = (url: string) => URL.revokeObjectURL(url);
  const stop = () => {
    ticket += 1;
    stopLayoutWorker(session, revoke);
    session = undefined;
  };
  const attach = (
    started: LayoutWorkerSession | undefined,
    mine: number,
    message: StartMessage,
  ) => {
    if (!started) {
      return;
    }
    if (mine !== ticket) {
      stopLayoutWorker(started, revoke);
      return;
    }
    session = started;
    started.worker.onmessage = (event) => receive(listener, event.data);
    started.worker.postMessage(message);
  };
  return {
    stop,
    start(message) {
      stop();
      if (!scriptUrl || message.positions.length === 0) {
        return;
      }
      const mine = ++ticket;
      void startLayoutWorker({
        scriptUrl,
        ticket: mine,
        isCurrent: (current) => current === ticket,
        fetchScript: fetchWorkerSource,
        createObjectUrl: (source) =>
          URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
        revokeObjectUrl: revoke,
        createWorker: (url) => new Worker(url, { type: "module" }),
      }).then((started) => attach(started, mine, message));
    },
  };
}

function receive(listener: LayoutListener, data: unknown): void {
  const message = data as { type?: unknown; positions?: unknown } | null;
  if (message?.type === "done") {
    listener.settled();
  }
  if (
    message?.type === "positions" &&
    message.positions instanceof Float32Array
  ) {
    listener.moved(message.positions);
  }
}

async function fetchWorkerSource(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Layout worker failed to load");
  }
  return response.text();
}
