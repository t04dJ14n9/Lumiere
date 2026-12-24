/**
 * Long host work as a generator that yields between pieces, so the host can
 * run it in one go (tests) or give other events a turn between slices.
 */
const SLICE_MS = 8;

export function runSteps<Result>(steps: Generator<void, Result>): Result {
  let step = steps.next();
  while (!step.done) {
    step = steps.next();
  }
  return step.value;
}

/** `undefined` when `isStale` said, between two slices, that nobody waits for the result. */
export async function runSliced<Result>(
  steps: Generator<void, Result>,
  isStale: () => boolean,
): Promise<Result | undefined> {
  let sliceStart = Date.now();
  let step = steps.next();
  while (!step.done) {
    if (Date.now() - sliceStart >= SLICE_MS) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (isStale()) {
        return undefined;
      }
      sliceStart = Date.now();
    }
    step = steps.next();
  }
  return step.value;
}
