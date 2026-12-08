import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { Linter, type Rule } from "eslint";
import tseslint from "typescript-eslint";

// AGENTS.md "Code norms": the readability limits apply to all source, and
// nothing may loosen them to make code pass. The linter cannot police its own
// configuration, so this test does.

const readability = {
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

test("the readability backlog stays deleted", () => {
  assert.equal(existsSync("eslint.legacy.mjs"), false);
});

test("the readability limits apply to all source, unchanged", async () => {
  // A computed specifier: the configuration is JavaScript without types.
  const path = "../../eslint.config.mjs";
  const { default: config } = (await import(path)) as {
    default: { files?: string[]; rules?: object }[];
  };
  const blocks = config.filter(
    (block) =>
      block.rules &&
      Object.keys(readability).some((rule) => rule in block.rules!),
  );
  assert.equal(blocks.length, 1, "one configuration block sets the limits");
  const [block] = blocks;
  assert.deepEqual(block!.files, [
    "src/**/*.{ts,tsx}",
    "packages/*/src/**/*.{ts,tsx}",
  ]);
  // Only tests are exempt: all product code meets the limits.
  assert.deepEqual((block as { ignores?: string[] }).ignores, ["**/*.test.ts"]);
  for (const [rule, setting] of Object.entries(readability)) {
    assert.deepEqual(
      (block!.rules as Record<string, unknown>)[rule],
      setting,
      rule,
    );
  }
});

// Each reviewed exception, by file and the rules it disables. Adding one
// needs a reason in the comment and an entry here, in the same review.
const allowed = [
  "packages/core/src/types.ts: @typescript-eslint/no-empty-object-type",
  "packages/core/src/types.ts: @typescript-eslint/no-empty-object-type",
  "packages/markdown/src/markdown/html/index.ts: @typescript-eslint/triple-slash-reference",
  "packages/markdown/test/browser/fake-host.ts: @typescript-eslint/no-this-alias",
  "packages/pdf/src/extension/plugins/agentBridge/mcp/server.ts: preserve-caught-error",
  "packages/pdf/src/shared/look-up.ts: no-control-regex",
  "packages/pdf/src/webview/engine.tsx: react-hooks/exhaustive-deps",
  "packages/pdf/test/unit/identity/contribution-parity.test.ts: @typescript-eslint/no-explicit-any",
  "packages/pdf/test/vscode/workbench.ts: no-empty-pattern",
];

test("inline lint exceptions are the reviewed ones, each with a reason", () => {
  const found: string[] = [];
  for (const root of [
    "src",
    "test",
    "scripts",
    "packages/core/src",
    "packages/core/test",
    "packages/markdown/src",
    "packages/markdown/test",
    "packages/markdown/scripts",
    "packages/pdf/src",
    "packages/pdf/test",
    "packages/pdf/scripts",
  ]) {
    for (const path of readdirSync(root, {
      recursive: true,
      encoding: "utf8",
    })) {
      if (
        !/\.(ts|tsx|mts|mjs|js)$/.test(path) ||
        path.endsWith("lint-rules.test.ts")
      ) {
        continue;
      }
      const file = `${root}/${path.replaceAll("\\", "/")}`;
      for (const line of readFileSync(file, "utf8").split("\n")) {
        const directive = /eslint-disable(?:-next-line|-line)?\b(.*)$/.exec(
          line,
        );
        if (!directive) {
          continue;
        }
        const [rules, reason] = directive[1]!.split(" -- ");
        assert.ok(reason?.trim(), `${file}: an exception needs "-- <reason>"`);
        assert.ok(
          rules?.trim(),
          `${file}: an exception must name the rules it disables`,
        );
        found.push(`${file}: ${rules!.trim()}`);
      }
    }
  }
  for (const entry of found) {
    assert.ok(
      !Object.keys(readability).some((rule) => entry.includes(rule)),
      `readability limits have no exceptions: ${entry}`,
    );
  }
  assert.deepEqual(found.sort(), [...allowed].sort());
});

// AGENTS.md: "Reach other capabilities through injected services and typed
// events, never by importing another plugin's internals." The
// `architecture/boundaries` rule holds Lumiere's plugins to it (their
// `api`, `manifest` and `protocol` files are the public ones) and, for
// Lumiere PDF's, allows another plugin's types and the listed files below.

/**
 * The PDF plugin files that import another plugin's code, each with the
 * modules it takes, and no others. The list only shrinks.
 */
const pdfCrossPluginImports: Record<string, string[]> = {
  "agentBridge/handoff.ts": ["pdf/files", "pdfRegions/regions-enabled"],
  "agentBridge/mcp/ide-context-tabs.ts": ["pdf/files"],
  "agentBridge/mcp/ide-context.ts": ["ideContext/adapter", "pdf/files"],
  "agentBridge/mcp/tools/pdf-annotations.ts": ["pdf/files"],
  "agentBridge/mcp/tools/pdf-info.ts": ["pdf/files"],
  "agentBridge/mcp/tools/pdf-notes.ts": ["pdf/files"],
  "agentBridge/mcp/tools/pdf-open.ts": ["pdf/files"],
  "agentBridge/mcp/tools/pdf-text-source.ts": ["pdf/files"],
  "pdf/note-link.ts": ["pdfRegions/regions-enabled"],
  "pdfBacklinks/plugin.ts": ["pdf/files"],
  "pdfBookmarks/plugin.ts": ["pdf/files"],
  "pdfHistory/commands.ts": ["pdf/panel-target"],
  "pdfToolbar/panel-controls.ts": ["pdf/panel-target"],
};

interface ConfigBlock {
  plugins?: { architecture?: { rules: { boundaries: Rule.RuleModule } } };
  rules?: Record<string, unknown>;
}

async function boundaryBlock(): Promise<ConfigBlock> {
  const path = "../../eslint.config.mjs";
  const { default: config } = (await import(path)) as {
    default: ConfigBlock[];
  };
  return config.find((candidate) => candidate.plugins?.architecture)!;
}

/** How many boundary errors `code` has as `file`, under the real rule. */
async function boundaryReports(
  file: string,
  code: string,
  allowances?: Record<string, string[]>,
): Promise<number> {
  const block = await boundaryBlock();
  const [severity, options] = block.rules!["architecture/boundaries"] as [
    string,
    object,
  ];
  const messages = new Linter({ configType: "flat" }).verify(
    code,
    [
      {
        files: ["**/*.ts"],
        languageOptions: { parser: tseslint.parser },
        plugins: block.plugins as never,
        rules: {
          "architecture/boundaries": [
            severity,
            allowances ? { pdfCrossPluginImports: allowances } : options,
          ],
        } as never,
      },
    ],
    { filename: resolve(file) },
  );
  assert.deepEqual(
    messages.filter((message) => message.fatal),
    [],
    "the sample parses",
  );
  return messages.filter((message) => message.ruleId).length;
}

const plugins = "packages/pdf/src/extension/plugins";

test("a PDF plugin may not import another plugin's code", async () => {
  const file = `${plugins}/pdfToolbar/x.ts`;
  assert.equal(
    await boundaryReports(file, 'import { chat } from "../agentBridge/chat";'),
    1,
  );
  // Deeper in the other plugin, and as a re-export.
  assert.equal(
    await boundaryReports(
      file,
      'import { server } from "../agentBridge/mcp/server";',
    ),
    1,
  );
  assert.equal(
    await boundaryReports(file, 'export { chat } from "../agentBridge/chat";'),
    1,
  );
  assert.equal(
    await boundaryReports(
      `${plugins}/agentBridge/mcp/tools/x.ts`,
      'import { bars } from "../../../pdfToolbar/status-bar";',
    ),
    1,
  );
});

test("a new file may not take the helpers the listed files take", async () => {
  // pdf/files and pdf/panel-target are imported by the files listed for
  // them, not by every plugin file.
  assert.equal(
    await boundaryReports(
      `${plugins}/pdfToolbar/x.ts`,
      'import { displayPath } from "../pdf/files";',
    ),
    1,
  );
  // And a listed file takes only the modules it is listed for.
  assert.equal(
    await boundaryReports(
      `${plugins}/pdfToolbar/panel-controls.ts`,
      'import { displayPath } from "../pdf/files";',
    ),
    1,
  );
});

test("a PDF plugin may use another plugin's types, its own files and what its file is listed for", async () => {
  const file = `${plugins}/pdfToolbar/panel-controls.ts`;
  const imports = [
    'import type { Chat } from "../agentBridge/chat";',
    'import { type Chat } from "../agentBridge/chat";',
    'export type { Chat } from "../agentBridge/chat";',
    'import { bars } from "./status-bar";',
    'import { defineManifest } from "../manifest";',
    'import { PanelTarget } from "../pdf/panel-target";',
  ];
  for (const code of imports) {
    assert.equal(await boundaryReports(file, code), 0, code);
  }
});

test("Lumiere's plugin boundary is as strict as before", async () => {
  const file = "packages/markdown/src/plugins/links/x.ts";
  assert.equal(
    await boundaryReports(file, 'import { x } from "../render/internal";'),
    1,
  );
  assert.equal(
    await boundaryReports(file, 'import type { X } from "../render/internal";'),
    1,
  );
  assert.equal(
    await boundaryReports(file, 'import { x } from "../render/api";'),
    0,
  );
});

test("the PDF files that import another plugin's code are the reviewed ones, and each import is still needed", async () => {
  const block = await boundaryBlock();
  assert.deepEqual(block.rules!["architecture/boundaries"], [
    "error",
    { pdfCrossPluginImports },
  ]);
  for (const [name, modules] of Object.entries(pdfCrossPluginImports)) {
    const file = `${plugins}/${name}`;
    const source = readFileSync(file, "utf8");
    assert.equal(await boundaryReports(file, source), 0, file);
    for (const module of modules) {
      // Without this allowance the file's real source is an error: the
      // entry is not stale.
      const without = {
        ...pdfCrossPluginImports,
        [name]: modules.filter((other) => other !== module),
      };
      assert.ok(
        (await boundaryReports(file, source, without)) > 0,
        `${file} still imports ${module}`,
      );
    }
  }
});
