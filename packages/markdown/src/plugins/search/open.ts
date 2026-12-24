import { frontmatter } from "../../markdown/properties";
import { loadYaml } from "../../markdown/properties/load-yaml";
import type { OpenTarget } from "./protocol";

/** Resolve a search result path to a vault open call. */
export function resolveSearchOpen(
  vault: { file(path: string): { uri: string } | undefined },
  target: OpenTarget,
):
  | {
      uri: string;
      options: { offset?: number; side?: boolean; tab?: boolean };
    }
  | undefined {
  const file = vault.file(target.path);
  if (!file) {
    return undefined;
  }
  return {
    uri: file.uri,
    options: {
      ...(target.offset !== undefined ? { offset: target.offset } : {}),
      ...(target.side ? { side: true } : {}),
      ...(target.tab ? { tab: true } : {}),
    },
  };
}

/** Where `name`'s line starts in a note's frontmatter. */
export function propertyOffset(text: string, name: string): number | undefined {
  const yaml = frontmatter(text)?.yaml;
  const root = yaml?.document.contents;
  if (!yaml || !loadYaml().isMap(root)) {
    return undefined;
  }
  const pair = root.items.find(
    (item) => String((item.key as { value?: unknown }).value) === name,
  );
  const range = (pair?.key as { range?: [number, number, number] } | undefined)
    ?.range;
  return range && yaml.offset + range[0];
}
