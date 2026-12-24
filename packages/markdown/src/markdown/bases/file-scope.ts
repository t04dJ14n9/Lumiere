import { extensionOf } from "../../shared/vault-path";

/**
 * Which of the vault's files that are not notes a base can list or look up:
 * all, none, or those of a folder or an extension. A vault can hold tens of
 * thousands of them, so a base asks only for the ones it can use
 * (`scope-analysis.ts`); the host keeps a file when `inFileScope` says so.
 */
export type FileScope =
  | boolean
  | { folder: string }
  | { ext: string }
  | { any: FileScope[] }
  | { all: FileScope[] };

// A chain of `||` or `&&` joins two at a time: its scope is one list of them,
// not one nested in the next, which the host would refuse as too deep.
export function anyScope(scopes: readonly FileScope[]): FileScope {
  if (scopes.includes(true)) {
    return true;
  }
  const some = scopes.flatMap((scope) => {
    if (typeof scope === "object" && "any" in scope) {
      return scope.any;
    }
    return scope === false ? [] : [scope];
  });
  return some.length > 1 ? { any: some } : (some[0] ?? false);
}

export function allScopes(scopes: readonly FileScope[]): FileScope {
  if (scopes.includes(false)) {
    return false;
  }
  const some = scopes.flatMap((scope) => {
    if (typeof scope === "object" && "all" in scope) {
      return scope.all;
    }
    return scope === true ? [] : [scope];
  });
  return some.length > 1 ? { all: some } : (some[0] ?? true);
}

export function inFileScope(scope: FileScope, path: string): boolean {
  if (typeof scope === "boolean") {
    return scope;
  }
  if ("any" in scope) {
    return scope.any.some((one) => inFileScope(one, path));
  }
  if ("all" in scope) {
    return scope.all.every((one) => inFileScope(one, path));
  }
  if ("ext" in scope) {
    return extensionOf(path).toLowerCase() === scope.ext;
  }
  // Without case: never narrower than the filter it stands for.
  const folder = scope.folder.replace(/^\/+|\/+$/g, "").toLowerCase();
  return !folder || path.toLowerCase().startsWith(`${folder}/`);
}
