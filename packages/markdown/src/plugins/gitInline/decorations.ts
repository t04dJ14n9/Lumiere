import { StateField } from "@codemirror/state";
import type { EditorState, Extension, Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import type { DecorationSet } from "@codemirror/view";
import {
  LINES_ONLY,
  alignBlocks,
  rowMarkdown,
  tokens,
  wordDiff,
} from "../../shared/diff";
import type { WordBudget } from "../../shared/diff";
import {
  adoptPass,
  endLifetime,
  newLifetime,
} from "../../shared/render-lifetime";
import type { PassLifetime, PassOwner } from "../../shared/render-lifetime";
import type { DocHunk, GitDiff, HunkSet } from "../gitGutter/api";
import type { RenderService } from "../render/api";
import { currentHunk, lineMarks } from "./open";
import { ghostEstimatedHeight } from "./estimated-height";
import { groupByBlock, needsGhost } from "./groups";
import type { Change, ChangeGroup } from "./groups";
import { t } from "@workshop/l10n";

export interface InlineActions {
  readonly diff: GitDiff;
  readonly render: RenderService;
  /** The plugin's render work, drained when it is turned off. */
  readonly owner?: PassOwner;
}

/**
 * Word diffs past these token counts (one hunk, one rebuild) fall back to the
 * line-level view: tinted lines and the old text as a ghost above.
 */
export const HUNK_TOKENS = 1500;
export const REBUILD_TOKENS = 12_000;
/** The same limits in characters, for few very long tokens. */
const HUNK_CHARS = 20_000;
const REBUILD_CHARS = 200_000;

/** Removed words, struck through where they were. Read-only and not copied. */
class RemovedText extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: RemovedText): boolean {
    return other.text === this.text;
  }
  override toDOM(): HTMLElement {
    const element = document.createElement("del");
    element.className = "mw-gd-del mw-gi-removed";
    element.textContent = this.text.replace(/\n/g, " ⏎ ");
    element.setAttribute("aria-label", t("removed: {0}", this.text));
    return element;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

type GhostKind = "removed" | "before" | "added";

interface GhostModel {
  /** The changes it stands for, in document order; Restore puts all back. */
  readonly hunks: readonly DocHunk[];
  readonly markdown: string;
  readonly kind: GhostKind;
  /** The first changed line's number in the baseline. */
  readonly line: number;
  /** The baseline label when the ghost was built; a refresh rebuilds it. */
  readonly label: string;
}

/** A ghost's caption: what it is, and the line it stands for. */
function ghostCaption(
  { kind, line, label }: GhostModel,
  addedLine: number,
): string {
  if (kind === "added") {
    return t("Added · line {0}", addedLine);
  }
  return kind === "removed"
    ? t("Removed · line {0} in {1}", line, label)
    : t("Before · line {0} in {1}", line, label);
}

function sameHunk(a: DocHunk, b: DocHunk): boolean {
  return (
    a.kind === b.kind &&
    a.old === b.old &&
    a.oldLine === b.oldLine &&
    a.from === b.from &&
    a.to === b.to
  );
}

/**
 * Put all of a ghost's changes back. The button is disabled while the service
 * checks a fresh diff and writes, so a second click does nothing, and usable
 * again when nothing was written.
 */
export function restoreGhost(
  button: { disabled: boolean },
  state: EditorState,
  hunks: readonly DocHunk[],
  diff: GitDiff,
): void {
  // The widget's hunks have the offsets they were built with; the gutter's
  // field has them mapped through every edit since. Act on those.
  const current = hunks.flatMap((hunk) => currentHunk(state, diff, hunk) ?? []);
  if (current.length !== hunks.length) {
    return;
  }
  button.disabled = true;
  void diff.revert(current).then((restored) => {
    button.disabled = restored;
  });
}

const lifetimes = new WeakMap<HTMLElement, PassLifetime>();
const signals = new WeakMap<PassLifetime, AbortSignal>();

/** A block's other version, rendered, with Restore: removed, before, or added. */
class GhostBlock extends WidgetType {
  constructor(
    readonly model: GhostModel,
    private readonly actions: InlineActions,
  ) {
    super();
  }
  override eq(other: GhostBlock): boolean {
    const a = this.model;
    const b = other.model;
    return (
      a.markdown === b.markdown &&
      a.kind === b.kind &&
      a.label === b.label &&
      a.line === b.line &&
      a.hunks.length === b.hunks.length &&
      a.hunks.every((hunk, index) => sameHunk(hunk, b.hunks[index]!))
    );
  }
  override toDOM(view: EditorView): HTMLElement {
    const { hunks, kind } = this.model;
    const root = document.createElement("div");
    root.className = `mw-gi-ghost is-${kind}`;
    const caption = root.appendChild(document.createElement("div"));
    caption.className = "mw-gi-caption";
    caption.appendChild(document.createElement("span")).textContent =
      ghostCaption(this.model, view.state.doc.lineAt(hunks[0]!.from).number);
    const restore = caption.appendChild(document.createElement("button"));
    restore.type = "button";
    restore.className = "mw-gi-restore";
    restore.textContent = t("Restore");
    restore.title = t("Put the baseline text back");
    restore.addEventListener("mousedown", (event) => event.preventDefault());
    restore.addEventListener("click", (event) => {
      event.preventDefault();
      if (!restore.disabled) {
        restoreGhost(restore, view.state, hunks, this.actions.diff);
      }
    });
    const content = root.appendChild(document.createElement("div"));
    content.className = "mw-gi-ghost-body";
    const abort = new AbortController();
    const lifetime = newLifetime(this.actions.owner, () => abort.abort());
    signals.set(lifetime, abort.signal);
    lifetimes.set(root, lifetime);
    this.render(view, content, lifetime);
    return root;
  }
  private render(
    view: EditorView,
    content: HTMLElement,
    lifetime: PassLifetime,
  ): void {
    const { markdown } = this.model;
    const pending = this.actions.render.into(content, markdown, {
      signal: signals.get(lifetime)!,
      readOnly: true,
      measure: () => {
        if (lifetime.live) {
          view.requestMeasure();
        }
      },
    });
    void adoptPass(lifetime, pending)
      .then((kept) => {
        if (kept && lifetime.live) {
          view.requestMeasure();
        }
      })
      .catch(() => {
        if (lifetime.live) {
          content.textContent = markdown;
        }
      });
  }
  override destroy(dom: HTMLElement): void {
    const lifetime = lifetimes.get(dom);
    if (lifetime) {
      endLifetime(lifetime);
    }
  }
  override ignoreEvent(): boolean {
    return true;
  }
  /**
   * Reserve ghost body height before measure. Default (-1) is one line; a
   * multi-paragraph removal then collapses the map after an off-viewport rebuild.
   */
  override get estimatedHeight(): number {
    return ghostEstimatedHeight(this.model.markdown);
  }
}

/** One side of a hunk as Markdown, with its changed lines and words marked. */
export function ghostMarkdown(
  old: string,
  current: string,
  side: "before" | "after" = "before",
  words?: WordBudget,
): string {
  return alignBlocks(old, current)
    .map((row) => rowMarkdown(row, words))
    .flatMap((row) => (row[side] ? [row[side]] : []))
    .join("\n\n");
}

/** The shared word-diff budget of one rebuild. */
class Budget implements WordBudget {
  constructor(
    private left: number,
    private chars: number,
  ) {}
  /**
   * Whether a word diff of these texts fits; spends its tokens if so. Texts
   * are also capped by length, checked first: a few very long tokens cost
   * little in tokens but a lot to mark and protect.
   */
  spend(old: string, current: string): boolean {
    const length = old.length + current.length;
    if (length > HUNK_CHARS || length > this.chars) {
      return false;
    }
    const cost = tokens(old).length + tokens(current).length;
    if (cost > HUNK_TOKENS || cost > this.left) {
      return false;
    }
    this.left -= cost;
    this.chars -= length;
    return true;
  }
}

interface Context {
  readonly actions: InlineActions;
  readonly budget: Budget;
}

function ghost(
  model: Omit<GhostModel, "label">,
  { actions }: Context,
  at: { pos: number; side: 1 | -1 },
): Range<Decoration> {
  const widget = new GhostBlock(
    { ...model, label: actions.diff.label() },
    actions,
  );
  return Decoration.widget({ widget, block: true, side: at.side }).range(
    at.pos,
  );
}

/** A block removed whole: just the removed text, not its neighbours. */
function removedGhost(
  state: EditorState,
  hunk: DocHunk,
  context: Context,
): Range<Decoration> {
  const markdown = ghostMarkdown(hunk.old, "", "before", context.budget);
  const { diff } = context.actions;
  const at = hunk.atEnd
    ? { pos: hunk.from, side: 1 as const }
    : {
        // Above a block it sat in, which would hide it.
        pos: Math.min(
          hunk.from,
          diff.blockRange(state, hunk.from, hunk.from).from,
        ),
        side: -1 as const,
      };
  return ghost(
    { hunks: [hunk], markdown, kind: "removed", line: hunk.oldLine },
    context,
    at,
  );
}

/** One ghost above the blocks a group of changes is in. */
function blockGhost(
  state: EditorState,
  group: ChangeGroup,
  context: Context,
): Range<Decoration> {
  const hunks = group.changes.map((change) => change.hunk);
  const kind = group.changes.every((change) => change.pureAddition)
    ? "added"
    : "before";
  // Whole enclosing blocks, so a table keeps its header and code its fences.
  const { from, old, now } = context.actions.diff.context(
    state,
    hunks,
    group.range,
  );
  const markdown = ghostMarkdown(
    old,
    now,
    kind === "added" ? "after" : "before",
    // Passages too long to mark in the text are too long to mark here.
    group.changes.some((change) => change.rendered)
      ? context.budget
      : LINES_ONLY,
  );
  const changed = hunks.find((hunk) => hunk.kind !== "added") ?? hunks[0]!;
  return ghost({ hunks, markdown, kind, line: changed.oldLine }, context, {
    pos: from,
    side: -1,
  });
}

/** What a change marks in the note's own text. */
function textMarks(
  state: EditorState,
  { hunk, rendered, long }: Change,
  diff: GitDiff,
): Range<Decoration>[] {
  if (hunk.kind === "deleted") {
    return [];
  }
  if (hunk.kind === "added") {
    return lineMarks(state, hunk, "mw-gi-added", diff);
  }
  if (rendered || long) {
    return lineMarks(state, hunk, "mw-gi-modified", diff);
  }
  return wordMarks(hunk, state.sliceDoc(hunk.from, hunk.to));
}

function groupDecorations(
  state: EditorState,
  group: ChangeGroup,
  context: Context,
): Range<Decoration>[] {
  const marks = group.changes.flatMap((change) =>
    textMarks(state, change, context.actions.diff),
  );
  // A rendered block hides source marks: show its other version above it.
  if (group.changes.some(needsGhost)) {
    return [blockGhost(state, group, context), ...marks];
  }
  const removed = group.changes
    .filter((change) => change.hunk.kind === "deleted")
    .map((change) => removedGhost(state, change.hunk, context));
  return [...removed, ...marks];
}

/** A rewritten passage as removed-word widgets and inserted-word marks. */
function wordMarks(hunk: DocHunk, current: string): Range<Decoration>[] {
  const out: Range<Decoration>[] = [];
  let at = hunk.from;
  for (const segment of wordDiff(hunk.old, current)) {
    if (segment.type === "delete") {
      out.push(
        Decoration.widget({
          widget: new RemovedText(segment.text),
          side: -1,
        }).range(at),
      );
    } else {
      const end = at + segment.text.length;
      if (segment.type === "insert" && segment.text.trim()) {
        out.push(
          Decoration.mark({ class: "mw-gd-ins mw-gi-inserted" }).range(at, end),
        );
      }
      at = end;
    }
  }
  return out;
}

export function buildInline(
  state: EditorState,
  set: HunkSet,
  actions: InlineActions,
): DecorationSet {
  if (set.hunks.length === 0) {
    return Decoration.none;
  }
  const { diff } = actions;
  const budget = new Budget(REBUILD_TOKENS, REBUILD_CHARS);
  const groups = groupByBlock(set.hunks, {
    state,
    baseline: diff.baseline() ?? "",
    enclosing: (from, to) => diff.blockRange(state, from, to),
    fits: (hunk) => budget.spend(hunk.old, state.sliceDoc(hunk.from, hunk.to)),
  });
  const ranges = groups.flatMap((group) =>
    groupDecorations(state, group, { actions, budget }),
  );
  return Decoration.set(ranges, true);
}

/** Track-changes decorations, rebuilt when the gutter recomputes its hunks. */
export function inlineChanges(actions: InlineActions): Extension {
  const { field } = actions.diff;
  const generation = (state: EditorState) =>
    state.field(field, false)?.generation;
  return StateField.define<DecorationSet>({
    create: (state) => {
      const set = state.field(field, false);
      return set ? buildInline(state, set, actions) : Decoration.none;
    },
    update(value, tr) {
      const set = tr.state.field(field, false);
      if (!set) {
        return Decoration.none;
      }
      if (generation(tr.startState) !== set.generation || tr.reconfigured) {
        return buildInline(tr.state, set, actions);
      }
      return value.map(tr.changes);
    },
    provide: (self) => EditorView.decorations.from(self),
  });
}
