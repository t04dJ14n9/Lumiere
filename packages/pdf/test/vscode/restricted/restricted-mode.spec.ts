import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { paths } from "../state";
import {
  command,
  contextMenu,
  expect,
  fitPage,
  openFile,
  pagePoint,
  pdfViewer,
  selectText,
  test,
} from "../workbench";

interface TrustReport {
  trusted: boolean;
  extensionActive: boolean;
  bridgeEnabled: boolean;
  target: string;
  clipboard: string;
  agentCalls: unknown[];
}

/** The probe's report, or undefined while it is missing or being written. */
function readReport(file: string): TrustReport | undefined {
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(file, "utf8")) as TrustReport;
  } catch {
    return undefined;
  }
}

test("Restricted Mode renders PDFs and ignores workspace agent settings", async ({
  workbench: page,
}) => {
  await openFile(page, "docs/outline.pdf");
  const viewer = await pdfViewer(page);
  await fitPage(page, viewer);
  await expect(viewer.locator('.page[data-page-index="0"] img')).toBeVisible();
  const at = await pagePoint(viewer, 1);
  await selectText(page, viewer, at(74, 94), at(205, 94));
  await contextMenu(page, at(100, 94), "Copy Link for Agents");

  const reportFile = path.join(paths.workspace, "trust-state.json");
  // The probe writes the report after the command returns, so a read can
  // catch it missing or half written: that is "not yet", not a failure. The
  // report that matched is the one checked, not a second read of the file.
  const seen: { report: TrustReport | undefined } = { report: undefined };
  await expect
    .poll(async () => {
      await command(page, "PDF Test: Report Workspace Trust");
      seen.report = readReport(reportFile);
      return seen.report?.clipboard ?? "";
    })
    .toMatch(/^@docs\/outline\.pdf#page=1\n\n> /u);
  const report = seen.report!;
  expect(report.trusted).toBe(false);
  expect(report.extensionActive).toBe(true);
  expect(report.bridgeEnabled).toBe(false);
  expect(report.target).toBe("clipboard");
  expect(report.agentCalls).toEqual([]);
  const workspace = JSON.parse(
    readFileSync(
      path.join(paths.workspace, ".vscode", "settings.json"),
      "utf8",
    ),
  ) as Record<string, unknown>;
  expect(workspace["vscodian.pdf.agentBridge.enabled"]).toBe(true);
  expect(workspace["vscodian.pdf.copyLinkForAgent.target"]).toBe("claudeCode");
  const discovery = path.join(paths.home, ".agent-pdf-viewer", "bridges");
  expect(
    existsSync(discovery)
      ? readdirSync(discovery).filter((file) => file.endsWith(".json"))
      : [],
  ).toEqual([]);
});
