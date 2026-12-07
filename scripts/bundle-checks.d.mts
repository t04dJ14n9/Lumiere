/** See bundle-checks.mjs. */
export function keepsBasenameCreate(extensionJs: string): boolean;
/** See bundle-checks.mjs. */
export const gatedBundleRows: readonly string[];
/** See bundle-checks.mjs. */
export const hostExcludedPackages: readonly string[];
/** See bundle-checks.mjs. */
export function hostExcludedImportChain(
  inputs: Record<string, { imports: { path: string }[] }>,
  entry: string,
  bundled: Record<string, { bytesInOutput: number }>,
): string[] | null;
/** See bundle-checks.mjs. */
export const sidePageExcludedPackages: readonly string[];
/** See bundle-checks.mjs. */
export function excludedImportChain(options: {
  inputs: Record<string, { imports: { path: string }[] }>;
  entry: string;
  bundled: Record<string, { bytesInOutput: number }>;
  packages: readonly string[];
}): string[] | null;
export interface BundleRowGrowth {
  name: string;
  before: number;
  now: number;
}
/** See bundle-checks.mjs. */
export function bundleGrowth(
  current: Record<string, number>,
  baseline: Record<string, number>,
  tolerance: number,
): { failures: BundleRowGrowth[]; warnings: BundleRowGrowth[] };
