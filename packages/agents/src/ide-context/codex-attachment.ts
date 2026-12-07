/** Codex deduplicates files, but its loading view can silently drop an attachment. */
export const CODEX_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;

interface AttachmentOptions {
  delays?: readonly number[];
  wait(ms: number): Promise<void>;
  isLive?: (() => boolean) | undefined;
  attach(retry: boolean, open: boolean): Promise<void>;
}

/** Return on the first successful call. Repeat the attachment while the view loads. */
export function attachCodexFile(options: AttachmentOptions): Promise<boolean> {
  return new Promise((resolve, reject) => {
    async function deliver() {
      let attached = false;
      const delays = options.delays ?? [0, ...CODEX_RETRY_DELAYS_MS];
      for (const [index, delay] of delays.entries()) {
        if (delay > 0) {
          await options.wait(delay);
        }
        if (options.isLive?.() === false) {
          break;
        }
        try {
          await options.attach(index > 0, !attached);
          attached = true;
          resolve(true);
        } catch {
          // Keep the clipboard fallback if every attempt fails.
        }
      }
      resolve(attached);
    }
    void deliver().catch(reject);
  });
}
