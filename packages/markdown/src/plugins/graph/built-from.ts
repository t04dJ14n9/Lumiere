import type { VaultIndex } from "../vault/api";
import { versionStamp } from "../../shared/version-stamp";
import type { HeldScope } from "./choose";

/**
 * What a drawing sent to the panel was built from. The index resolves after
 * every typing pause, and a pause that moves no file, link or property
 * leaves the drawing as it was: building it again would give the same graph.
 */
export interface BuiltFrom {
  scope: HeldScope;
  index: VaultIndex;
  stamp: string;
}

/**
 * The counters a graph reads: its notes (files, and whether each has its
 * metadata), their links and how those resolve, and the properties that name
 * and colour a node. The graph resolves each link itself, as the files stand,
 * and a file with a new time is registered again, which decides where a link
 * goes when two names differ only in case; so `files` counts as well as
 * `paths`. A change to a note's text elsewhere moves none of them.
 */
function stampOf(index: VaultIndex): string | undefined {
  return versionStamp(index, "files", "paths", "links", "properties");
}

/** `undefined` when the index keeps no counters: then every request draws. */
export function builtFrom(scope: HeldScope): BuiltFrom | undefined {
  const index = scope.vault.index;
  const stamp = stampOf(index);
  return stamp === undefined ? undefined : { scope, index, stamp };
}

/** Whether drawing `scope` now would give what `built` already shows. */
export function isUnchanged(
  built: BuiltFrom | undefined,
  scope: HeldScope | undefined,
): boolean {
  return (
    built !== undefined &&
    scope !== undefined &&
    built.scope === scope &&
    built.index === scope.vault.index &&
    built.stamp === stampOf(built.index)
  );
}
