/**
 * Makes this test process read as a dedicated worker, so that
 * webview/graph/layout-worker.ts listens. Import it before that module.
 */
(
  globalThis as { DedicatedWorkerGlobalScope?: unknown }
).DedicatedWorkerGlobalScope = class {
  static [Symbol.hasInstance](): boolean {
    return true;
  }
};
