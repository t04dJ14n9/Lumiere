import assert from "node:assert/strict";
import { test } from "node:test";
import { NavigationIntent } from "../../src/shared/navigation-intent";
import { fakeJsx, findElement } from "./support/fake-jsx";
import { fakeReact } from "./support/fake-react";
import { loadHook } from "./support/load-hook";

interface FieldProps {
  onQuery: (query: string) => void;
  onStep: (direction: 1 | -1) => void;
}

/** A search of a document whose words are each on the pages `hitPages` gives. */
function setUp(hitPages: Record<string, number[]>) {
  let hits: number[] = [];
  let active = -1;
  const searched: string[] = [];
  const revealed: [number, boolean][] = [];
  const search = {
    search: ({ text }: { text: string }) => {
      searched.push(text);
      hits = hitPages[text] ?? [];
      active = hits.length ? 0 : -1;
      return Promise.resolve({ status: "complete" });
    },
    clear: () => undefined,
    listHits: () =>
      hits.map((pageIndex) => ({
        pageIndex,
        bounds: { x: 0, y: 0, width: 1, height: 1 },
      })),
    getHitCount: () => hits.length,
    getActiveHitIndex: () => active,
    goToHit: (index: number) => {
      active = index;
    },
  };
  const intent = new NavigationIntent();
  const navigation = {
    intent,
    currentPage: 1,
    // As the viewer's: a move supersedes whatever was in flight.
    reveal: (page: number, _rect: unknown, deliberate: boolean) => {
      intent.advance();
      revealed.push([page, deliberate]);
    },
  };
  let waiting: (() => void) | undefined;
  const hooks = fakeReact();
  const { SearchBar } = loadHook(
    "search-bar.tsx",
    {
      "react/jsx-runtime": fakeJsx,
      react: hooks.react,
      "@embedpdf/plugin-search/contract": { SearchToken: {} },
      "@embedpdf/react/search": {
        useSearchState: () => ({
          status: "complete",
          hitCount: hits.length,
          activeHitIndex: active,
        }),
      },
      "@embedpdf/react/runtime": { useOptionalCapability: () => search },
    },
    {
      window: {
        setTimeout: (run: () => void) => {
          waiting = run;
          return 1;
        },
        clearTimeout: () => {
          waiting = undefined;
        },
      },
    },
  ) as { SearchBar: (props: unknown) => unknown };
  const field = (): FieldProps => {
    const tree = hooks.render(() =>
      SearchBar({ navigation, focusRequest: 1, onPreviewEnd: () => undefined }),
    );
    const bar = findElement(tree, "div")!;
    const children = bar.props.children as { props: FieldProps }[];
    return children[0]!.props;
  };
  return {
    searched,
    revealed,
    intent,
    type(query: string) {
      field().onQuery(query);
      field();
    },
    step: (direction: 1 | -1) => field().onStep(direction),
    /** The debounce runs out, and the search ends. */
    async pause() {
      const run = waiting;
      waiting = undefined;
      run?.();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test("scrolling during the pause stops the jump, not the search", async () => {
  const view = setUp({ word: [3] });
  view.type("word");
  view.intent.interrupt();
  await view.pause();
  assert.deepEqual(view.searched, ["word"]);
  assert.deepEqual(view.revealed, []);
});

test("Enter right after typing more searches what the field says", async () => {
  const view = setUp({ transf: [0, 1], transformer: [4, 5] });
  view.type("transf");
  await view.pause();
  view.type("transformer");
  view.step(1);
  await new Promise((resolve) => setImmediate(resolve));
  await view.pause();
  assert.deepEqual(view.searched, ["transf", "transformer"]);
  // Entered, so it is a jump Back returns from.
  assert.deepEqual(view.revealed.at(-1), [5, true]);
  view.step(1);
  assert.deepEqual(view.revealed.at(-1), [6, true]);
});
