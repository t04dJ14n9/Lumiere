import { Facet } from "@codemirror/state";
import type {
  Extension,
  StateEffect,
  StateEffectType,
} from "@codemirror/state";

type EffectTest = (effect: StateEffect<unknown>) => boolean;

/**
 * Effects that feed only their own plugin's state and decorations. Live
 * Preview redraws every block for a transaction that carries any other
 * effect, since a renderer may depend on it (its README, "Incremental
 * invalidation"); a transaction whose effects are all registered here, or
 * the editor's focus, redraws only what its edit or selection touches.
 *
 * Register an effect only when no block renderer, reveal rule or Live
 * Preview decoration can read what it changes. Register it from the state
 * field that consumes it (`provide: () => decorationOnlyEffect(type)`), so
 * the exemption is installed exactly when the effect has meaning.
 */
export const decorationOnlyEffects = Facet.define<EffectTest, EffectTest>({
  combine: (tests) => (effect) => tests.some((test) => test(effect)),
});

/** Marks `type` as an effect that never changes what Live Preview draws. */
export function decorationOnlyEffect<Value>(
  type: StateEffectType<Value>,
): Extension {
  return decorationOnlyEffects.of((effect) => effect.is(type));
}
