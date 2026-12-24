import { readFile } from "node:fs/promises";
import ts from "typescript";

/** What only package.json holds: scripts/contributions.ts writes it there. */
const UNUSED_AT_RUN_TIME = new Set(["menus", "keybindings", "views"]);

/**
 * `source` of a plugin's manifest without the menus, keybindings and views it
 * contributes, blanked in place so that the rest keeps its line numbers.
 */
export function withoutContributions(source) {
  const file = ts.createSourceFile(
    "manifest.ts",
    source,
    ts.ScriptTarget.Latest,
  );
  let text = source;
  const blank = (from, to) => {
    const removed = text.slice(from, to).replace(/[^\n]/g, " ");
    text = text.slice(0, from) + removed + text.slice(to);
  };
  const visit = (node) => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(file) === "contributes" &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const item of node.initializer.properties) {
        if (item.name && UNUSED_AT_RUN_TIME.has(item.name.getText(file))) {
          const comma = /^\s*,/.exec(source.slice(item.end))?.[0].length ?? 0;
          blank(item.getStart(file), item.end + comma);
        }
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return text;
}

/** Bundles the plugins' manifests without them: no window loads them. */
export const stripContributions = {
  name: "strip-contributions",
  setup(build) {
    build.onLoad(
      { filter: /[/\\]plugins[/\\]\w+[/\\]manifest\.ts$/ },
      async (args) => ({
        contents: withoutContributions(await readFile(args.path, "utf8")),
        loader: "ts",
      }),
    );
  },
};
