import type { Budget } from "./budget";
import type { ResolveLink } from "./link-resolver";
import type { BaseNoteEntry } from "./types";
import type { RuntimeVal } from "./values";

export interface EvalContext {
  /** The row's note; a summary formula has none. */
  entry?: BaseNoteEntry;
  thisEntry?: BaseNoteEntry;
  formulas: Record<string, string>;
  formulaCache: Map<string, RuntimeVal>;
  formulaStack: Set<string>;
  nowMs: number;
  resolveLink: ResolveLink;
  budget: Budget;
  /** `value`, `index`, `acc`, `key` and `values`, over properties so named. */
  locals?: ReadonlyMap<string, RuntimeVal> | undefined;
}
