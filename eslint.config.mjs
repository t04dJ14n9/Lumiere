import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import path from "node:path";
// Same baseline as PDF Workbench, with architecture boundaries for this project.
const pdfPlugins = /\/packages\/pdf\/src\/extension\/plugins\/([^/]+)\/(.+)$/;
/** Whether an import or re-export brings in types only, which compile away. */
function isTypeOnly(node) {
  return (
    node.importKind === "type" ||
    node.exportKind === "type" ||
    (node.specifiers?.length > 0 &&
      node.specifiers.every(
        (specifier) =>
          specifier.importKind === "type" || specifier.exportKind === "type",
      ))
  );
}
const boundaries = {
  meta: {
    type: "problem",
    schema: [
      {
        type: "object",
        properties: {
          pdfSharedModules: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      boundary: "Import violates the pure layer or plugin boundary: {{source}}",
    },
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");
    const pdfSharedModules = new Set(context.options[0]?.pdfSharedModules);
    function check(node) {
      if (!node.source) {
        return;
      }
      const source = node.source.value;
      const target = source.startsWith(".")
        ? path.resolve(path.dirname(file), source).replaceAll("\\", "/")
        : source;
      const pure =
        /\/src\/(kernel|shared|markdown)\//.test(file) ||
        /\/packages\/(core|agents|scroll|l10n)\/src\//.test(file);
      let invalid =
        pure &&
        (source === "vscode" ||
          source.startsWith("node:") ||
          /\/src\/(host|webview|plugins|workers)\//.test(target));
      const owner = file.match(/\/src\/plugins\/([^/]+)\//)?.[1];
      if (owner) {
        const other = target.match(/\/src\/plugins\/([^/]+)\/([^/]+)$/);
        invalid ||= Boolean(
          other &&
          other[1] !== owner &&
          !/^(api|manifest|protocol)(\.ts)?$/.test(other[2]),
        );
        invalid ||=
          /\/src\/host\//.test(target) &&
          !(target.endsWith("/host/api/types") && node.importKind === "type");
        invalid ||=
          /\/src\/webview\//.test(target) &&
          !target.includes("/src/webview/ui/");
      }
      // A PDF plugin (packages/pdf/src/extension/plugins/<id>/) reaches
      // another through its injected service, so another plugin's types may
      // be imported, but its code only from a shared module.
      const pdfOwner = file.match(pdfPlugins)?.[1];
      const pdfOther = target.match(pdfPlugins);
      invalid ||= Boolean(
        pdfOwner &&
        pdfOther &&
        pdfOther[1] !== pdfOwner &&
        !isTypeOnly(node) &&
        !pdfSharedModules.has(`${pdfOther[1]}/${pdfOther[2]}`),
      );
      if (invalid) {
        context.report({ node, messageId: "boundary", data: { source } });
      }
    }
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
    };
  },
};
// Code norms (AGENTS.md, "Code norms"). Style rules apply to all code; size
// rules apply to source, not tests.
const style = {
  curly: ["error", "all"],
  "one-var": ["error", "never"],
};
const size = {
  "no-nested-ternary": "error",
  "max-depth": ["error", 4],
  "max-lines": [
    "error",
    { max: 400, skipBlankLines: true, skipComments: true },
  ],
  "max-lines-per-function": [
    "error",
    { max: 60, skipBlankLines: true, skipComments: true, IIFEs: true },
  ],
  complexity: ["error", 15],
  "max-params": ["error", 4],
  "no-restricted-syntax": [
    "error",
    {
      selector: ":function > Identifier.params[name='this']",
      message:
        "Do not spread a class across files with `this:` functions. Extract a collaborator that receives only the state it needs.",
    },
    {
      selector: "PropertyDefinition[value.type='Identifier']",
      message:
        "Do not attach imported functions to a class as fields. Define a method or call a collaborator.",
    },
  ],
};
export default tseslint.config(
  {
    ignores: [
      // Other checkouts of this repository: git worktrees (AGENTS.md puts
      // them in .worktree/) and agents' worktrees.
      ".worktree/**",
      ".claude/worktrees/**",
      // Build output, including the sample plugin's.
      // Throw-away measurement scripts (not part of the product).
      "packages/markdown/docs/obsidian-measurements/**",
      "**/dist/**",
      ".cache/**",
      "test-results/**",
      "playwright-report/**",
      "**/artifacts/**",
      // The VS Code build that `pnpm test:vscode` downloads when none is installed.
      ".vscode-test/**",
      // Throwaway measurement scripts for docs/vim-caret.md (run by hand, not shipped).
      "packages/markdown/docs/vim-caret-measurements/**",
      // PDFs generated for the PDF tests.
      "packages/pdf/test/fixtures/generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
    plugins: { architecture: { rules: { boundaries } } },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],
      "architecture/boundaries": [
        "error",
        {
          // Code a PDF plugin may import from another PDF plugin (types
          // always may be). Each is a helper, not a capability, that lives in
          // the plugin that grew it; the list only shrinks, and is pinned in
          // test/unit/lint-rules.test.ts.
          pdfSharedModules: [
            // The IDE context packet of a PDF, which the agent bridge serves.
            "ideContext/adapter",
            // PDF files through VS Code's file system, and their display path.
            "pdf/files",
            // Which editor a command is for (`PanelTarget`, `commandTarget`).
            "pdf/panel-target",
            // Whether the regions setting is on.
            "pdfRegions/regions-enabled",
          ],
        },
      ],
      eqeqeq: ["error", "always"],
    },
  },
  { files: ["**/*.{ts,tsx}", "**/*.mjs"], rules: style },
  {
    files: ["src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"],
    ignores: ["**/*.test.ts"],
    rules: size,
  },
  {
    // The PDF viewer's React UI.
    files: ["packages/pdf/src/webview/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    // Floating promises are lint errors: a promise is awaited, returned, or
    // explicitly discarded with `void`. `void` only records the decision; it
    // neither handles a rejection nor makes the work part of teardown.
    // Conventions (lint cannot prove them; review does):
    // - Detached work has an error sink: a `.catch` that logs or reports, or
    //   a function documented as never rejecting (it catches inside).
    // - Lifecycle work (stop, cleanup, dispose) is returned or awaited by its
    //   owner, or tracked by something that awaits it; never `void`ed.
    files: ["src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"],
    ignores: ["**/*.test.ts"],
    languageOptions: {
      parserOptions: {
        project: [
          "./tsconfig.json",
          "./packages/core/tsconfig.json",
          "./packages/agents/tsconfig.json",
          "./packages/scroll/tsconfig.json",
          "./packages/l10n/tsconfig.json",
          "./packages/l10n/test/tsconfig.json",
          "./packages/markdown/tsconfig.json",
          "./packages/markdown/src/host/tsconfig.json",
          "./packages/markdown/src/webview/tsconfig.json",
          "./packages/markdown/src/plugins/tsconfig.host.json",
          "./packages/markdown/src/plugins/tsconfig.webview.json",
          "./packages/markdown/src/workers/tsconfig.json",
          "./packages/markdown/src/workers/tsconfig.web.json",
          "./packages/pdf/tsconfig.json",
          "./packages/pdf/src/host/tsconfig.json",
          "./packages/pdf/src/extension/tsconfig.json",
          "./packages/pdf/src/webview/tsconfig.json",
          "./packages/pdf/src/engine-worker/tsconfig.json",
          "./packages/pdf/src/bridge-stdio/tsconfig.json",
        ],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { arguments: false, attributes: false } },
      ],
    },
  },
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        fetch: "readonly",
      },
    },
  },
);
