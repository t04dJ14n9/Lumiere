import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completionKeymap,
  completionStatus,
  currentCompletions,
  moveCompletionSelection,
  selectedCompletion,
  selectedCompletionIndex,
  setSelectedCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import {
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import {
  bindCaller,
  type CallerBound,
  type Context,
  type Plugin,
} from "@workshop/core";
import type {} from "../editor/api";
import type { LocalSuggestions, Suggest, SuggestionTrigger } from "./api";
import { CancelToken } from "../../shared/rpc/lifecycle";
import { protocol, type Suggestion } from "./protocol";
import { acceptSuggestion, type BlockIdHost } from "./accept";
import { labelMatches } from "./rank";
import { fieldSuggestions } from "./field";
import { registerCompletionHooks } from "../../shared/completion-hooks";
import {
  allowsSuggestions,
  acceptedEdit,
  asksForSuggestions,
  drillEdit,
  startsUnselected,
  typedLinkEdit,
} from "./completion";

registerCompletionHooks({ completionStatus, moveCompletionSelection });

export const suggestWebview: Plugin = {
  name: "suggest",
  inject: { required: ["editor", "rpc"] },
  provides: ["suggest"],
  apply(ctx) {
    ctx.effect(() =>
      registerCompletionHooks({ completionStatus, moveCompletionSelection }),
    );
    registerSources(ctx);
    registerCompletions(ctx);
  },
};
function registerSources(ctx: Context): void {
  const complete: Suggest["complete"] = (text, caret) =>
    fieldSuggestions(ctx, text, caret);
  const service: Suggest & CallerBound<Suggest> = {
    register: (source) => ctx.on("suggest/trigger", source),
    complete,
    [bindCaller]: (caller) => ({
      register: (source) => caller.on("suggest/trigger", source),
      complete,
    }),
  };
  ctx.provide("suggest", service);
}
function registerCompletions(ctx: Context): void {
  const pending = new Set<CancelToken>();
  ctx.effect(() => () => {
    for (const token of pending) {
      token.cancel();
    }
    pending.clear();
  });
  const source = (context: CompletionContext) => {
    const trigger = ctx.bail("suggest/trigger", context);
    if (!trigger) {
      return null;
    }
    // Resolve the kind first so tags may open inside code / frontmatter
    // (Obsidian); links and local lists stay blocked there.
    const kind = "options" in trigger ? undefined : trigger.kind;
    if (!allowsSuggestions(context.state, context.pos, kind)) {
      return null;
    }
    return "options" in trigger
      ? localCompletions(trigger)
      : requestCompletions(ctx, { context, trigger, pending });
  };
  ctx.effect(() =>
    ctx.editor.extend(
      [
        autocompletion({
          override: [source],
          icons: false,
          maxRenderedOptions: 50,
          defaultKeymap: false,
          addToOptions: [{ render: renderSwatch, position: 20 }],
        }),
        keymap.of([
          {
            key: "Escape",
            run: (view) =>
              completionStatus(view.state) === "active" &&
              closeCompletion(view),
          },
          // As in Obsidian: Tab takes the suggestion without finishing the
          // link, so `#` or `|` can follow.
          { key: "Tab", run: acceptWithTab },
          // With no row selected Enter does nothing, as in Obsidian, rather
          // than break the line inside the brackets.
          { key: "Enter", run: holdsUnselected },
          { key: "Shift-Enter", run: (view) => linkAsTyped(ctx, view) },
          // Obsidian 1.13: Ctrl+N and Ctrl+P move through suggestions on
          // every platform.
          { key: "Ctrl-n", run: moveCompletionSelection(true) },
          { key: "Ctrl-p", run: moveCompletionSelection(false) },
          ...completionKeymap.filter((binding) => binding.key !== "Escape"),
        ]),
        EditorView.inputHandler.of((view, _from, _to, text) =>
          drillInto(view, text),
        ),
        openOnRequest(ctx),
        deselectUnasked,
      ],
      { slot: "suggest" },
    ),
  );
}

/**
 * Opens suggestions after an edit that asks for them (Insert Wikilink, a
 * deletion). CodeMirror itself only updates a list already open on deletion.
 */
function openOnRequest(ctx: Context) {
  return ViewPlugin.fromClass(
    class {
      private destroyed = false;
      constructor(private readonly view: EditorView) {}
      update(update: ViewUpdate): void {
        const isTriggered = () =>
          completionStatus(update.state) === null &&
          isTypingName(ctx, update.state);
        if (!asksForSuggestions(update.transactions, isTriggered)) {
          return;
        }
        // A view cannot dispatch while it is updating.
        queueMicrotask(() => {
          if (!this.destroyed) {
            startCompletion(this.view);
          }
        });
      }
      destroy(): void {
        this.destroyed = true;
      }
    },
  );
}

function isUnselectedList(state: EditorState): boolean {
  const [first] = currentCompletions(state) as readonly HostCompletion[];
  return first?.unselected === true;
}

function holdsUnselected(view: EditorView): boolean {
  return (
    selectedCompletionIndex(view.state) === null && isUnselectedList(view.state)
  );
}

/**
 * CodeMirror selects the first row of every list it shows, and can only be
 * told not to for all of them, so a list that opens with none drops it here.
 */
const deselectUnasked = ViewPlugin.fromClass(
  class {
    private destroyed = false;
    private shown: readonly Completion[] | undefined;
    constructor(private readonly view: EditorView) {}
    update({ state }: ViewUpdate): void {
      const list = currentCompletions(state);
      // The same array while only the selection moves, so arrows keep theirs.
      if (!list.length || list === this.shown) {
        return;
      }
      this.shown = list;
      if (!isUnselectedList(state)) {
        return;
      }
      // A view cannot dispatch while it is updating.
      queueMicrotask(() => {
        if (!this.destroyed) {
          this.view.dispatch({ effects: setSelectedCompletion(-1) });
        }
      });
    }
    destroy(): void {
      this.destroyed = true;
    }
  },
);

function linkAsTyped(ctx: Context, view: EditorView): boolean {
  if (completionStatus(view.state) === null) {
    return false;
  }
  const { state } = view;
  const pos = state.selection.main.head;
  const trigger = ctx.bail("suggest/trigger", { state, pos });
  if (!trigger || "options" in trigger) {
    return false;
  }
  const edit = typedLinkEdit(state, trigger, pos);
  if (!edit) {
    return false;
  }
  closeCompletion(view);
  view.dispatch(edit);
  return true;
}

/** Whether the caret ends a link or tag that a list is asked for. */
function isTypingName(ctx: Context, state: EditorState): boolean {
  const pos = state.selection.main.head;
  const trigger = ctx.bail("suggest/trigger", { state, pos });
  return !!trigger && !("options" in trigger);
}

async function requestCompletions(
  ctx: Context,
  options: {
    context: CompletionContext;
    trigger: SuggestionTrigger;
    pending: Set<CancelToken>;
  },
): Promise<CompletionResult | null> {
  const { context, trigger, pending } = options;
  const token = new CancelToken();
  pending.add(token);
  context.addEventListener("abort", () => token.cancel(), {
    onDocChange: true,
  });
  try {
    const items = await ctx.rpc.call(
      protocol,
      "query",
      {
        kind: trigger.kind,
        query: trigger.query,
        ...(trigger.note === undefined ? {} : { note: trigger.note }),
        ...(trigger.bare && { bare: true }),
        ...(trigger.destination && { destination: trigger.destination }),
        ...(trigger.kind === "block" &&
          trigger.note === undefined && { caret: context.pos }),
        ...((trigger.kind === "link" || trigger.kind === "tag") && {
          line: context.state.doc.lineAt(context.pos).number - 1,
        }),
      },
      { token },
    );
    if (context.aborted || token.cancelled) {
      return null;
    }
    return {
      from: trigger.from,
      filter: false,
      getMatch: (option) =>
        items.some((item) => item.keepTyped)
          ? []
          : labelMatches(trigger.kind, matched(trigger), option.label),
      options: items.map((item) => hostCompletion(ctx, trigger, item)),
    };
  } catch (error) {
    if (!token.cancelled) {
      ctx.logger.warn("Suggestions unavailable", error);
    }
    return null;
  } finally {
    pending.delete(token);
  }
}

function hostCompletion(
  ctx: Context,
  trigger: SuggestionTrigger,
  item: Suggestion,
): HostCompletion {
  return {
    label: item.label,
    detail: item.detail,
    drills: drillsOf(trigger, item),
    unselected: startsUnselected(trigger),
    apply: (view, _completion, from, to) =>
      acceptSuggestion({
        view,
        edit: accepted(view, { range: { from, to }, item, trigger }),
        blockId: item.blockId,
        host: blockIdHost(ctx),
      }),
  };
}

/** What the query matches in a label: a nested subpath's last part. */
function matched({ kind, query }: SuggestionTrigger): string {
  return kind === "heading" ? query.split("#").at(-1)! : query;
}

/** A row of the host's list, and the characters that go on inside it. */
interface HostCompletion extends Completion {
  drills: string;
  unselected: boolean;
}

/**
 * As in Obsidian: `#` goes on from a note or heading of a `[[` list, `^` from
 * a note. With nothing typed both are only typed, so `[[#` stays this note's.
 */
function drillsOf(trigger: SuggestionTrigger, item: Suggestion): string {
  const { kind, query, destination } = trigger;
  if (!query || destination || item.keepTyped) {
    return "";
  }
  // A Markdown link goes on only from its draft.
  if (item.replaceLink && item.draft === undefined) {
    return "";
  }
  if (kind === "link") {
    return "#^";
  }
  // A PDF bookmark carries its title after `|`, and holds nothing.
  const written = item.draft ?? item.insert;
  return kind === "heading" && !written.includes("|") ? "#" : "";
}

function blockIdHost(ctx: Context): BlockIdHost {
  return {
    write: (blockId) => ctx.rpc.call(protocol, "addBlockId", blockId),
    changed: () => ctx.rpc.notify(protocol, "blockChanged", {}),
    warn: (message, error) => ctx.logger.warn(message, error),
  };
}

/** A completion from a local list: Tab does not take it. */
interface LocalCompletion extends Completion {
  local: true;
  swatch?: string;
}

export function localCompletions(list: LocalSuggestions): CompletionResult {
  return {
    from: list.at,
    filter: false,
    options: list.options.map((option): LocalCompletion => ({
      label: option.label,
      local: true,
      ...(option.swatch && { swatch: option.swatch }),
      apply: (view, _completion, from, to) =>
        view.dispatch({
          ...option.apply(view.state, { from, to }),
          userEvent: "input.complete",
        }),
    })),
  };
}

function renderSwatch(completion: Completion): Node | null {
  const swatch = (completion as Partial<LocalCompletion>).swatch;
  if (!swatch) {
    return null;
  }
  const element = document.createElement("span");
  element.className = "md-highlight-swatch";
  element.dataset.highlight = swatch;
  return element;
}

function accepted(
  view: EditorView,
  suggestion: Omit<Parameters<typeof acceptedEdit>[1], "tab">,
) {
  return drilling
    ? drillEdit(view.state, suggestion, drilling)
    : acceptedEdit(view.state, { ...suggestion, tab: acceptingWithTab });
}

/** Set while `#` or `^` accepts, as `acceptingWithTab` is. */
let drilling: "#" | "^" | undefined;

function drillInto(view: EditorView, text: string): boolean {
  if (
    (text !== "#" && text !== "^") ||
    completionStatus(view.state) !== "active" ||
    // The edit is made at one caret; the others must still get the character.
    view.state.selection.ranges.length > 1
  ) {
    return false;
  }
  const selected = selectedCompletion(view.state) as Partial<HostCompletion>;
  if (!selected?.drills?.includes(text)) {
    return false;
  }
  drilling = text;
  try {
    return acceptCompletion(view);
  } finally {
    drilling = undefined;
  }
}

/** Set while Tab accepts, which CodeMirror's apply callback cannot tell. */
let acceptingWithTab = false;

function acceptWithTab(view: EditorView): boolean {
  if (completionStatus(view.state) !== "active") {
    return false;
  }
  if (holdsUnselected(view)) {
    return true;
  }
  // Obsidian's Tab leaves a highlight colour list open and takes nothing.
  if ((selectedCompletion(view.state) as Partial<LocalCompletion>)?.local) {
    return true;
  }
  acceptingWithTab = true;
  try {
    return acceptCompletion(view);
  } finally {
    acceptingWithTab = false;
  }
}
