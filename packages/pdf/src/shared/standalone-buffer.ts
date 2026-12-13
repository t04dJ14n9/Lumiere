/**
 * The bytes as an ArrayBuffer holding exactly them, for a message or a host
 * that takes ownership of the copy. A view of a larger buffer is copied: a
 * Node Buffer from the pool, or a subarray, has a `buffer` that is the whole
 * pool, and `slice()` on a Buffer is another view, not a copy. A whole
 * buffer is returned as it is, without a copy.
 */
export function standaloneBuffer(bytes: Uint8Array): ArrayBuffer {
  const { buffer, byteOffset, byteLength } = bytes;
  return buffer instanceof ArrayBuffer &&
    byteOffset === 0 &&
    byteLength === buffer.byteLength
    ? buffer
    : new Uint8Array(bytes).buffer;
}
