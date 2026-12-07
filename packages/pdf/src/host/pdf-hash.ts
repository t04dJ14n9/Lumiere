import { createHash } from "node:crypto";

const HASH_SLICE_BYTES = 16 * 2 ** 20;

export async function hashInSlices(bytes: Uint8Array): Promise<string> {
  const hash = createHash("sha256");
  for (let start = 0; start < bytes.byteLength; start += HASH_SLICE_BYTES) {
    if (start > 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    hash.update(bytes.subarray(start, start + HASH_SLICE_BYTES));
  }
  return hash.digest("hex");
}
