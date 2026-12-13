/**
 * The bytes of each `load` (see `PdfDelivery` in shared/messages.ts): in the
 * message, as VS Code sends them, or fetched from the host's URL. Only the
 * newest load is opened: a fetch that a later load overtook is dropped.
 */
import { t } from "@workshop/l10n";
import { parseLoadMessage, type LoadMessage } from "../shared/load-message";

export interface LoadTarget {
  /** Open the PDF. */
  open(data: ArrayBuffer): void;
  /** The bytes could not be read; the message says why. */
  fail(message: string): void;
}

/** What the viewer does for a load, each step in the order `receiveHostLoad` runs them. */
export interface LoadSteps {
  /** The new load begins: the previous viewer's messages are retired. */
  begin(): void;
  /** The load's number, for the patches the viewer sends back. */
  numbered(load: number): void;
  /** What the page shows for the load: its annotations, reading place, settings and side panel. */
  remember(load: LoadMessage): void;
  /** The bytes of the load are opened. */
  open(load: LoadMessage): void;
  /** The load was refused; the message says why. */
  refuse(message: string): void;
}

/**
 * Accept or refuse a `load` from the host. The message is checked in full
 * before any step runs, so a refused load runs only `refuse`: the document,
 * the inbox generation and the settings stay as they were. An accepted load
 * runs `begin`, `numbered`, `remember` and `open`, in that order.
 */
export function receiveHostLoad(message: unknown, steps: LoadSteps): boolean {
  const load = parseLoadMessage(message);
  if (!load) {
    steps.refuse(t("The PDF data from the extension is not readable."));
    return false;
  }
  steps.begin();
  steps.numbered(load.load);
  steps.remember(load);
  steps.open(load);
  return true;
}

/** Receives load messages; `fetchBytes` fetches a URL's body. */
export function createLoadReceiver(
  target: LoadTarget,
  fetchBytes: (url: string) => Promise<ArrayBuffer>,
): (message: LoadMessage) => void {
  let latest = 0;
  return (message) => {
    const load = ++latest;
    if ("url" in message) {
      fetchBytes(message.url).then(
        (data) => {
          if (load === latest) {
            target.open(data);
          }
        },
        (error: unknown) => {
          if (load === latest) {
            target.fail(
              t("The PDF could not be downloaded: {0}", String(error)),
            );
          }
        },
      );
      return;
    }
    const data = asArrayBuffer(message.data);
    if (data) {
      target.open(data);
    } else {
      target.fail(t("The PDF data from the extension is not readable."));
    }
  };
}

/** A same-origin fetch of the bytes; the host's cookie authenticates it. */
export async function fetchPdfBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`.trim());
  }
  return response.arrayBuffer();
}

function asArrayBuffer(value: unknown): ArrayBuffer | undefined {
  if (value instanceof ArrayBuffer) {
    return value;
  }
  if (!ArrayBuffer.isView(value)) {
    return undefined;
  }
  return value.buffer.slice(
    value.byteOffset,
    value.byteOffset + value.byteLength,
  ) as ArrayBuffer;
}
