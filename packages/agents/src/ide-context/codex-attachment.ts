interface AttachmentOptions {
  delays?: readonly number[];
  wait(ms: number): Promise<void>;
  isLive?: (() => boolean) | undefined;
  attach(retry: boolean): Promise<void>;
}

/** Stop on success: a later add-file could attach to a different draft. */
export async function attachCodexFile(
  options: AttachmentOptions,
): Promise<boolean> {
  const delays = options.delays ?? [0, 10];
  for (const [attempt, delay] of delays.entries()) {
    if (attempt > 0 && delay > 0) {
      await options.wait(delay);
    }
    if (options.isLive?.() === false) {
      return false;
    }
    try {
      await options.attach(attempt > 0);
      return true;
    } catch {
      // Retry a rejected command before falling back to the clipboard.
    }
  }
  return false;
}
