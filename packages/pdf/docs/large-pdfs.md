# Large PDFs

What the viewer does with a PDF's bytes, and the largest file it opens.

## One read per change, for every pane

Each editor of a PDF has its `PdfSource` (`src/host/viewer/source.ts`), but
the file behind them is shared (`src/host/viewer/shared-file.ts`), one per
file URI and host, kept while an editor of it is open:

- one watcher for the file, however many panes show it;
- a change on disk, once it has settled (150 ms), is read and hashed once,
  and the bytes go to every pane, each of which reloads only if they differ
  from what it shows (or from what it just wrote);
- panes that read the file at the same moment (opening it, a reload) share
  that read. A read that has finished is not handed out again: the next one
  reads the file, so a pane never opens bytes older than the file.

The SHA-256 (which names the annotation file) is computed in 16 MB slices,
yielding between them, so a large PDF does not hold up the extension host.

## The size limit

The viewer opens PDFs up to **512 MB** (`MAX_PDF_BYTES`). A larger file is
refused before it is read, with a message naming the file and the limit. The
file is not streamed instead: the engine opens a PDF only
from its whole bytes in memory, and those are held by the extension host,
the message to the viewer, and the engine's WASM heap, so a much larger
file would risk the webview rather than only be slow.

The bookmark reader for `[[paper.pdf#` completions has its own, lower
limit (200 MB), as it runs in the extension host.

## Why the viewer cannot load a PDF by range

Serving the bytes in ranges would not help. EmbedPDF 3.0.0, the engine the
viewer runs, opens a document in the browser only from all its bytes:

- `LocalEngine.open` (`@embedpdf/engine`) accepts `kind: "bytes"`,
  `"layerBytes"` and `"layerFile"` and rejects anything else ("local engine
  only supports OpenInput.kind === 'bytes', 'layerBytes' or 'layerFile'").
  `bytes` and `layerBytes` take a `Uint8Array | ArrayBuffer` of the whole
  file, which becomes the `open.fatMem` / `open.layerMemBase` request: the
  whole file copied into PDFium's WASM heap.
- `layerFile` is the one input PDFium range-reads, and only from a file
  path on the native Node runtime: in the WASM runtime the worker answers
  "'layerFile' needs the native Node runtime; open the file's bytes
  instead" (`@embedpdf/engine-services`, `handleOpen`).
- The inputs that load from a server (`id`, `token`, `grant`) belong to the
  cloud engine and speak EmbedPDF's own document API, not HTTP ranges of a
  file.
- PDFium's own progressive loading (`FPDFAvail_*`, `FPDF_LoadCustomDocument`
  with a block reader) needs synchronous reads from inside the WASM call.
  The runtime ships `FPDF_LoadCustomDocument` in its function table, but no
  input or request of EmbedPDF 3 reaches it, and a page cannot answer a
  synchronous read from the network without blocking the worker.

So what the extension does instead is hold as few copies as it can:

- VS Code sends the bytes in the `load` message; the extension host keeps
  none of them once sent.
- The viewer page lets its copy go as soon as the engine has opened
  the document (`engine.tsx`). Until then it hands the engine a view, which
  the engine copies: an `ArrayBuffer` would be moved into the worker,
  leaving nothing for the main-thread engine to open if the worker fails.
