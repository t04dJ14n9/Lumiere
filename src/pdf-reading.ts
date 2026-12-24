import type { RootContext, Services } from "@workshop/core";
import type {} from "@workshop/markdown/host";

/** The page the reader is on, from VSCodian PDF's editor in the active tab. */
export function pdfReading(root: RootContext): Services["pdfReading"] {
  return {
    page(pdfUri) {
      const active = root.service("pdfPanels")?.active;
      return active && active.uri.toString() === pdfUri.split("#")[0]
        ? active.view?.page
        : undefined;
    },
    onChange(listener) {
      const changed = root.service("pdfPanels")?.onDidChange(listener);
      return () => void changed?.dispose();
    },
  };
}
