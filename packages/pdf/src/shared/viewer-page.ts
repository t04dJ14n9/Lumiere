import { l10nLanguage, l10nMeta } from "@workshop/l10n";
import type { ToolbarSettings } from "./toolbar-settings";

/** What a viewer page is made of. */
export interface ViewerPageParts {
  /** The URL of one of the viewer's built files: viewer.js, viewer.css, embedpdf.wasm. */
  asset(name: string): string;
  /** Where the page's files come from, for its policy. */
  readonly cspSource: string;
  /** Scripts run only with it. */
  readonly nonce: string;
  readonly toolbar: ToolbarSettings;
}

/**
 * The viewer page, in VS Code's webview.
 * Scripts load only with the nonce; the PDF engine needs `wasm-unsafe-eval`,
 * and its worker starts from a blob URL. The toolbar setting is in the page,
 * so the first paint has the right layout; later changes arrive as messages.
 * The engine's file is `embedpdf.wasm` (PDFium's build).
 */
export function viewerPageHtml(parts: ViewerPageParts): string {
  const { asset, cspSource, nonce, toolbar } = parts;
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    // React and EmbedPDF position pages and overlays with inline styles.
    `style-src ${cspSource} 'unsafe-inline'`,
    `img-src ${cspSource} blob: data:`,
    `font-src ${cspSource}`,
    `connect-src ${cspSource} blob:`,
    `worker-src blob:`,
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="${attribute(l10nLanguage())}">
<head>
  <meta charset="UTF-8">
  ${l10nMeta()}
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${asset("viewer.css")}">
  <title>PDF</title>
</head>
<body>
  <div id="root" data-pdfium-wasm="${asset("embedpdf.wasm")}" data-toolbar="${toolbar.mode}"></div>
  <script nonce="${nonce}" src="${asset("viewer.js")}"></script>
</body>
</html>`;
}

function attribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}
