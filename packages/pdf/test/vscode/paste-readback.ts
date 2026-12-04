import { expect } from "@playwright/test";

export async function readExpectedPaste(
  save: () => Promise<void>,
  read: () => string,
  expected: string,
  reportMismatch?: (error: unknown) => void,
): Promise<string> {
  let pasted = "";
  await expect
    .poll(async () => {
      await save();
      try {
        pasted = read();
        return pasted;
      } catch {
        return undefined;
      }
    })
    .toBe(expected)
    // Only the GUI checklist collects mismatches to report them together.
    .catch(reportMismatch);
  // The next read could see another write, even after a successful match.
  return pasted;
}
