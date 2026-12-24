import { EditorState } from "@codemirror/state";
import {
  buildInline,
  ghostMarkdown,
} from "../../../../src/plugins/gitInline/decorations";
import {
  computeHunks,
  hunkField,
} from "../../../../src/plugins/gitGutter/hunks";
import {
  outerBlock,
  peekContext,
} from "../../../../src/plugins/gitGutter/peek";
import type { GitDiff } from "../../../../src/plugins/gitGutter/api";
import type { RenderService } from "../../../../src/plugins/render/api";
import type { Target } from "../target";

/**
 * No Markdown language: @codemirror/lang-markdown itself takes ~10 s to
 * parse a 100 000-space line (upstream, before any plugin code runs), so
 * with it this harness would time the editor's parser, not our code. Block
 * ranges then come from our own splitter.
 */
const LANGUAGE: never[] = [];

/** The inline decorations of `now` against `base`, as the plugin builds them. */
function inline(base: string, now: string) {
  const state = EditorState.create({
    doc: now,
    extensions: [hunkField, ...LANGUAGE],
  });
  const diff = {
    field: hunkField,
    label: () => "HEAD",
    baseline: () => base,
    blockRange: outerBlock,
    context: peekContext,
  } as unknown as GitDiff;
  const set = { hunks: computeHunks(base, state.doc), generation: 1 };
  return buildInline(state, set, { diff, render: {} as RenderService });
}

export const targets: Record<string, Target> = {
  ghostMarkdown: { arity: 2, run: (a, b) => ghostMarkdown(a, b) },
  buildInline: { arity: 2, run: inline },
};
