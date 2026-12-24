/**
 * PDF.js, loaded only when a link on a mounted page, an arrival or a copy
 * needs it: it reads a page's text items, which Obsidian's `selection=`
 * numbers count, and its annotations. Its files sit beside the PDF engine's
 * (`scripts/viewer.mjs`).
 */
import type * as PdfJs from "pdfjs-dist";
import type { TextItem as PdfJsTextItem } from "pdfjs-dist/types/src/display/api";
import type { CropBox, TextItem } from "../shared/item-map";

/** Only a script that carries the page's nonce may load another. */
const NONCE = (
  globalThis.document?.currentScript as HTMLScriptElement | null | undefined
)?.nonce;

export interface PdfJsDocument {
  /** A page's text items (0-based page), and the crop box they are in. */
  page(index: number): Promise<{ items: TextItem[]; crop: CropBox }>;
  /** An annotation's box in PDF user space, by its `123R` name. */
  annotationRect(
    index: number,
    id: string,
  ): Promise<[number, number, number, number] | undefined>;
  destroy(): Promise<void>;
}

/** The worker's script is already here; starting it takes well under this. */
const WORKER_START_MS = 15_000;

/**
 * Settles once the worker speaks (PDF.js's says `ready` as it starts). One
 * that fails or stays silent is stopped: PDF.js would wait for it for ever.
 */
export function workerStart(
  worker: Pick<Worker, "addEventListener" | "terminate">,
  limit: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const giveUp = (): void => {
      clearTimeout(timer);
      worker.terminate();
      reject(new Error("PDF.js's worker did not start"));
    };
    const timer = setTimeout(giveUp, limit);
    worker.addEventListener("error", giveUp, { once: true });
    worker.addEventListener(
      "message",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

interface Library {
  pdfjs: typeof PdfJs;
  worker: PdfJs.PDFWorker;
  cMapUrl: string;
}

let loading: Promise<Library> | undefined;

/** PDF.js and its worker, once for the page; a load that failed is tried again. */
function library(): Promise<Library> {
  loading ??= load().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function load(): Promise<Library> {
  const base = new URL(
    document.getElementById("root")!.dataset.pdfiumWasm!,
    document.baseURI,
  );
  const fileUrl = (name: string): string => new URL(name, base).href;
  const [, source] = await Promise.all([
    addScript(fileUrl("pdfjs.js")),
    fetch(fileUrl("pdfjs-worker.js")).then((response) => {
      if (!response.ok) {
        throw new Error(`pdfjs-worker.js: ${response.status}`);
      }
      return response.blob();
    }),
  ]);
  const { vscodianPdfJs: pdfjs } = window as unknown as {
    vscodianPdfJs: typeof PdfJs;
  };
  // The page's policy lets a worker start from a blob only.
  const port = new Worker(
    URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
  );
  await workerStart(port, WORKER_START_MS);
  const worker = new pdfjs.PDFWorker({ port: port as unknown as null });
  return { pdfjs, worker, cMapUrl: fileUrl("cmaps/") };
}

function addScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.nonce = NONCE ?? "";
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`Could not load ${src}`));
    };
    document.head.append(script);
  });
}

export async function openPdfJs(
  data: Uint8Array,
  password: string | undefined,
): Promise<PdfJsDocument> {
  const { pdfjs, worker, cMapUrl } = await library();
  const task = pdfjs.getDocument({
    data,
    ...(password === undefined ? {} : { password }),
    worker,
    cMapUrl,
    cMapPacked: true,
    // A worker cannot read the webview's files: the page fetches the CMaps.
    useWorkerFetch: false,
    // The page's policy has no `unsafe-eval`.
    isEvalSupported: false,
    verbosity: 0,
  });
  const document = await task.promise;
  return {
    async page(index) {
      const page = await document.getPage(index + 1);
      // Exactly what Obsidian's text layer asks for: the numbers count these
      // items, and offsets count their strings as they are.
      const { items, styles } = await page.getTextContent({
        includeMarkedContent: true,
        disableNormalization: true,
      });
      return {
        items: items
          .filter((item): item is PdfJsTextItem => "str" in item)
          .map((item) => ({
            str: item.str,
            transform: item.transform as number[],
            width: item.width,
            height: item.height,
            vertical: styles[item.fontName]?.vertical ?? false,
          })),
        crop: page.view as unknown as CropBox,
      };
    },
    async annotationRect(index, id) {
      const page = await document.getPage(index + 1);
      const annotations = (await page.getAnnotations()) as {
        id: string;
        rect: [number, number, number, number];
      }[];
      return annotations.find((annotation) => annotation.id === id)?.rect;
    },
    destroy: () => task.destroy(),
  };
}
