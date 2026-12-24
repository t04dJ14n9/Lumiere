/** Timers by name, each restarted when it is set again before it fires. */
export class KeyedTimers {
  private readonly timers = new Map<
    string,
    { handle: ReturnType<typeof setTimeout>; due: number; run: () => void }
  >();

  /** Run `run` after `delay`, unless `key` is set again or cancelled first. */
  debounce(key: string, delay: number, run: () => void): void {
    this.cancel(key);
    const handle = setTimeout(() => {
      this.timers.delete(key);
      run();
    }, delay);
    this.timers.set(key, { handle, due: performance.now() + delay, run });
  }

  /** Run `run` after `delay` at the latest: an earlier time set for `key` stays. */
  within(key: string, delay: number, run: () => void): void {
    const due = this.timers.get(key)?.due ?? Infinity;
    if (performance.now() + delay < due) {
      this.debounce(key, delay, run);
    }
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
