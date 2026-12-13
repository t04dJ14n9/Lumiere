/** Timers by name, each restarted when it is set again before it fires. */
export class KeyedTimers {
  private readonly timers = new Map<
    string,
    { handle: ReturnType<typeof setTimeout>; run: () => void }
  >();

  has(key: string): boolean {
    return this.timers.has(key);
  }

  /** Run `run` after `delay`, unless `key` is set again or cancelled first. */
  debounce(key: string, delay: number, run: () => void): void {
    this.cancel(key);
    const handle = setTimeout(() => {
      this.timers.delete(key);
      run();
    }, delay);
    this.timers.set(key, { handle, run });
  }

  cancel(key: string): void {
    clearTimeout(this.timers.get(key)?.handle);
    this.timers.delete(key);
  }

  /** Runs now, rather than after its delay, each pending timer whose key starts with `prefix`. */
  flush(prefix: string): void {
    for (const [key, timer] of [...this.timers]) {
      if (key.startsWith(prefix)) {
        this.cancel(key);
        timer.run();
      }
    }
  }

  cancelAll(): void {
    for (const key of [...this.timers.keys()]) {
      this.cancel(key);
    }
  }
}
