import { keymap } from "@codemirror/view";
import type { Plugin } from "@workshop/core";
import type {} from "../editor/api";
import { continueLine, continueList } from "./commands";
import { enterBesideChildren } from "./child-enter";
import { enterAtEveryCaret, softBreakAtEveryCaret } from "./multi-enter";
import { continueBelow } from "./vim-open";
import { renumberOnEdit } from "./renumber";
import { pasteIntoListItem, pasteIntoQuote } from "./paste";
import { setVimListContinueHandler } from "../../shared/vim-hooks";
import { smartListsOn } from "../../markdown/smart-lists";
export const smartListsWebview: Plugin = {
  name: "smartLists",
  inject: { required: ["editor"] },
  apply(ctx) {
    ctx.effect(() => setVimListContinueHandler(continueBelow));
    ctx.effect(() =>
      ctx.editor.extend([
        keymap.of([
          {
            key: "Enter",
            run: (view) =>
              enterAtEveryCaret(view) ||
              enterBesideChildren(view) ||
              continueList(view),
            shift: (view) => softBreakAtEveryCaret(view) || continueLine(view),
          },
        ]),
        renumberOnEdit,
        // Filters run last first: the list paste is merged, then quoted,
        // then numbered.
        pasteIntoQuote,
        pasteIntoListItem,
        // Swap Line Up and Down move list items whole while this is on.
        smartListsOn.of(true),
      ]),
    );
  },
};
