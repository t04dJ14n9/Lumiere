import * as vscode from "vscode";

/**
 * Whether empty-page Select Region / viewrect Copy link is on.
 * Setting `vscodian.pdf.regions.enabled` (default false) is owned by pdfRegions.
 */
export function isRegionsEnabled(): boolean {
  return (
    vscode.workspace
      .getConfiguration("vscodian.pdf")
      .get<boolean>("regions.enabled", false) === true
  );
}
