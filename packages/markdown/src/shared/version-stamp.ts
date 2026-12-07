/**
 * The named counters of something that keeps them (a vault index's
 * `versions`) as one string. Two equal stamps of one object mean that nothing
 * the counters cover changed between them. `undefined` when it keeps no
 * counters (a test double): the caller then works as if it changed.
 */
export function versionStamp<Versions extends object>(
  holder: { readonly versions?: Versions },
  ...names: (keyof Versions)[]
): string | undefined {
  const { versions } = holder;
  return versions && names.map((name) => versions[name]).join(".");
}
