import {
  evaluateBaseView,
  parseBaseYaml,
  type BaseNoteEntry,
} from "../../../src/markdown/bases";
import { Budget } from "../../../src/markdown/bases/budget";
import { entryResolver } from "../../../src/markdown/bases/link-resolver";
import {
  createEvalContext,
  evalSource,
} from "../../../src/markdown/bases/runtime";
import { toText } from "../../../src/markdown/bases/text";
import type { RuntimeVal } from "../../../src/markdown/bases/values";
import { metadata } from "../../../src/markdown/metadata";
import { BaseSnapshots } from "../../../src/plugins/resources/base-snapshot";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

/** The sample note of the behaviour's examples. */
const DUNE = `---
price: 10
title: Dune
status: Done
done: false
due: 2025-01-31
rel: "[[Alien]]"
alias: "[[Alien|the alien]]"
url: https://example.com/x
n5: "5"
es: ""
el: []
list: [a, b]
obj: {a: 1, b: x}
tags: [book, sci/fi]
---
#inline/sub #book
[[Alien]] [[Alien#Ch 1]] [[Nowhere]]
![[cover.png]]
`;

export function snapshot(notes: Record<string, string>): BaseNoteEntry[] {
  const root = "file:///vault";
  const index = new MemoryVaultIndex({
    root,
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles(
    Object.keys(notes).map((path) => ({
      uri: `${root}/${path}`,
      path,
      mtime: new Date(2025, 2, 15, 18, 5, 7).getTime(),
      size: 1234,
    })),
  );
  for (const [path, text] of Object.entries(notes)) {
    if (path.endsWith(".md")) {
      index.setMetadata(path, metadata(text));
    }
  }
  return new BaseSnapshots(index).reply(undefined, undefined).entries!;
}

export const ENTRIES = snapshot({
  "Books/Dune.md": DUNE,
  "Alien.md": "---\nprice: 4\n---\n",
  "img/cover.png": "",
});

export const entryAt = (path: string): BaseNoteEntry =>
  ENTRIES.find((entry) => entry.path === path)!;

export const DUNE_ENTRY = entryAt("Books/Dune.md");

/** `img/cover.png` as a row. */
export const COVER: BaseNoteEntry = {
  path: "img/cover.png",
  basename: "cover",
  extension: "png",
  mtime: new Date(2025, 2, 15, 18, 5, 7).getTime(),
  ctime: new Date(2025, 2, 15, 18, 5, 7).getTime(),
  size: 20480,
  tags: [],
  links: [],
  embeds: [],
  backlinks: ["Books/Dune.md"],
};

export const NOW = new Date(2026, 11, 24, 14, 5, 9).getTime();

export interface Run {
  entry?: BaseNoteEntry;
  thisEntry?: BaseNoteEntry;
  formulas?: Record<string, string>;
  nowMs?: number;
}

export function value(source: string, run: Run = {}): RuntimeVal {
  const entry = run.entry ?? DUNE_ENTRY;
  const resolve = entryResolver(ENTRIES);
  return evalSource(
    source,
    createEvalContext({
      entry,
      ...(run.thisEntry && { thisEntry: run.thisEntry }),
      formulas: run.formulas ?? {},
      nowMs: run.nowMs ?? NOW,
      budget: new Budget(),
      resolveLink: (linktext, from) => resolve(linktext, from ?? entry.path),
    }),
  );
}

/** A value as the examples write it: texts in a list are quoted. */
function shown(val: RuntimeVal, inList: boolean): string {
  switch (val.kind) {
    case "null":
      return "empty";
    case "string":
      return inList ? JSON.stringify(val.value) : val.value;
    case "list":
      return `[${val.items.map((item) => shown(item, true)).join(",")}]`;
    case "error":
      return `${val.syntax ? "Syntax" : "Error"}: ${val.message}`;
    default:
      return toText(val);
  }
}

export const show = (source: string, run?: Run): string =>
  shown(value(source, run), false);

/** `[source, expected]` rows, compared all at once so a failure lists them. */
export function results(
  rows: readonly (readonly [string, string])[],
  run?: Run,
): [string, string][] {
  return rows.map(([source]) => [source, show(source, run)]);
}

/** A base of one table view over `entries`, its YAML given as an object. */
export function view(
  base: Record<string, unknown>,
  table: Record<string, unknown> = {},
  entries: BaseNoteEntry[] = ENTRIES,
) {
  const definition = parseBaseYaml(
    JSON.stringify({
      ...base,
      views: [{ type: "table", name: "T", ...table }],
    }),
  );
  return evaluateBaseView(definition, definition.views[0]!, entries, {
    nowMs: NOW,
  });
}
