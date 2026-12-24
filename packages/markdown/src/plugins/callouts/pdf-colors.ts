/**
 * The colours of `> [!PDF|red]` callouts, PDF++'s: a name from
 * `vscodian.pdf.linkColors` (the palette of a note's links to a PDF), or
 * `r,g,b`. Anything else keeps the default yellow of `callouts.css`.
 */

/** PDF++'s own palette, for a host with no setting (VSCodian PDF's default). */
const DEFAULT_PALETTE = {
  yellow: "#ffd000",
  red: "#ea5252",
  note: "#086ddd",
  important: "#bb61e5",
};

/** `255, 208, 0` for metadata that is three channels. */
export function pdfColorTuple(
  metadata: string | undefined,
): string | undefined {
  const channels = /^\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*$/u.exec(
    metadata ?? "",
  );
  const values = channels?.slice(1).map(Number);
  return values?.every((value) => value <= 255) ? values.join(", ") : undefined;
}

/** A rule for each name of the setting that has a `#rrggbb` colour. */
export function pdfCalloutCss(palette: unknown): string {
  const named =
    typeof palette === "object" && palette !== null && !Array.isArray(palette)
      ? palette
      : DEFAULT_PALETTE;
  return Object.entries(named)
    .flatMap(([name, color]) => {
      const hex = /^#([\da-f]{6})$/iu.exec(String(color))?.[1];
      if (!hex || !name.trim()) {
        return [];
      }
      const value = Number.parseInt(hex, 16);
      const tuple = [value >> 16, (value >> 8) & 255, value & 255].join(", ");
      // A CSS string: quotes, backslashes and line breaks are escaped.
      const quoted = name
        .trim()
        .toLowerCase()
        .replace(/["\\]/gu, "\\$&")
        .replace(/[\n\r\f]/gu, " ");
      return [
        `.callout[data-callout="pdf"][data-callout-metadata="${quoted}" i]{--callout-color:${tuple}}`,
      ];
    })
    .join("\n");
}
