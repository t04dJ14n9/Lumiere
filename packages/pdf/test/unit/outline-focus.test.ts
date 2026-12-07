import assert from "node:assert/strict";
import test from "node:test";
import {
  createOutlineFocus,
  LEAVE_RESTORE_MS,
  NATIVE_OUTLINE_ID,
  PDF_LUMIERE_EDITOR,
  RESTORE_PENDING_CONTEXT,
} from "../../src/extension/plugins/pdfOutline/focus";

/** PDF Outline's view id (`pdfOutline/outline-follower.ts`, which needs VS Code). */
const VIEW_ID = "lumiere.pdf.outline";

test("entering a Lumiere PDF editor runs no view command until PDF Outline is on screen", async () => {
  const executed: string[] = [];
  const focus = createOutlineFocus({
    execute: async (command) => {
      executed.push(command);
    },
    isOutlineShown: () => false,
    schedule: () => ({ dispose() {} }),
  });
  focus.sync(true);
  await settle();
  // Focusing a view reveals its container: from Search or Quick Open that
  // would swap the Search view for the Explorer.
  assert.deepEqual(executed, [], "the sidebar container is left as it is");
  focus.dispose();
  await settle();
  assert.deepEqual(executed, [], "nothing hidden, nothing to restore");
});

test("PDF Outline appearing replaces the native Outline once, without focusing a view", async () => {
  const executed: string[] = [];
  const focus = createOutlineFocus({
    execute: async (command) => {
      executed.push(command);
    },
    isOutlineShown: () => false,
    schedule: () => ({ dispose() {} }),
  });
  focus.sync(true);
  focus.outlineShown();
  await settle();
  assert.deepEqual(executed, [`${NATIVE_OUTLINE_ID}.removeView`]);
  assert.ok(!executed.includes(`${VIEW_ID}.focus`));
  executed.length = 0;
  focus.outlineShown();
  focus.sync(true);
  await settle();
  assert.deepEqual(executed, [], "shown again or re-entered is a no-op");
  focus.dispose();
  await settle();
});

test("a PDF activated under an Outline already on screen hides the native Outline at once", async () => {
  const executed: string[] = [];
  const focus = createOutlineFocus({
    execute: async (command) => {
      executed.push(command);
    },
    isOutlineShown: () => true,
    schedule: () => ({ dispose() {} }),
  });
  focus.sync(true);
  await settle();
  assert.deepEqual(executed, [`${NATIVE_OUTLINE_ID}.removeView`]);
  focus.dispose();
  await settle();
});

test("PDF Outline appearing with no PDF active hides nothing", async () => {
  const executed: string[] = [];
  const focus = createOutlineFocus({
    execute: async (command) => {
      executed.push(command);
    },
    schedule: () => ({ dispose() {} }),
  });
  focus.outlineShown();
  await settle();
  assert.deepEqual(executed, []);
  focus.dispose();
  await settle();
});

test("leaving a PDF opened under Search restores nothing it did not hide", async () => {
  const executed: string[] = [];
  let pending: (() => void) | undefined;
  const focus = createOutlineFocus({
    execute: async (command) => {
      executed.push(command);
    },
    activeCustomEditorViewType: () => undefined,
    schedule: (run) => {
      pending = run;
      return { dispose() {} };
    },
  });
  focus.sync(true);
  focus.sync(false);
  pending!();
  await settle();
  assert.deepEqual(
    executed,
    [],
    "focusing the native Outline would bring up the Explorer",
  );
});

const MARKDOWN_EDITOR = "lumiere.markdown.editor";

/**
 * A PDF focus whose leave timer the test fires itself. `screen.shown` is
 * whether PDF Outline is on screen, so whether the Explorer is the container
 * the reader is in; `active.viewType` is the custom editor in front.
 */
function pdfFocus() {
  const executed: unknown[][] = [];
  const screen = { shown: true };
  const active = { viewType: undefined as string | undefined };
  let pending: (() => void) | undefined;
  const focus = createOutlineFocus({
    execute: async (...call: unknown[]) => {
      executed.push(call);
    },
    isOutlineShown: () => screen.shown,
    activeCustomEditorViewType: () => active.viewType,
    leaveDelayMs: LEAVE_RESTORE_MS,
    schedule: (run) => {
      pending = run;
      return {
        dispose() {
          pending = undefined;
        },
      };
    },
  });
  return {
    focus,
    executed,
    screen,
    active,
    /** The leave timer elapses. */
    elapse: async () => {
      const run = pending;
      pending = undefined;
      run?.();
      await settle();
    },
    isLeavePending: () => pending !== undefined,
    commands: () => executed.map(([command]) => command),
  };
}

test("leaving restores native Outline after the debounce window", async () => {
  const { focus, executed, elapse, isLeavePending } = pdfFocus();
  focus.sync(true);
  await settle();
  executed.length = 0;
  focus.sync(false);
  assert.equal(isLeavePending(), true);
  assert.deepEqual(executed, []);
  await elapse();
  assert.deepEqual(executed, [
    [`${NATIVE_OUTLINE_ID}.focus`, { preserveFocus: true }],
  ]);
  focus.dispose();
  await settle();
});

test("a quick re-enter cancels the pending native Outline restore", async () => {
  const executed: string[] = [];
  let pending: (() => void) | undefined;
  const focus = createOutlineFocus({
    execute: async (command) => {
      executed.push(command);
    },
    schedule: (run) => {
      pending = run;
      return {
        dispose() {
          pending = undefined;
        },
      };
    },
  });
  focus.sync(true);
  focus.outlineShown();
  await settle();
  executed.length = 0;
  focus.sync(false);
  focus.sync(true);
  assert.equal(pending, undefined);
  await settle();
  assert.deepEqual(executed, []);
  focus.dispose();
  await settle();
});

test("leaving a PDF for a note restores the native Outline, once: Markdown Outline no longer swaps it", async () => {
  const { focus, executed, active, elapse, commands } = pdfFocus();
  focus.sync(true);
  await settle();
  assert.deepEqual(commands(), [`${NATIVE_OUTLINE_ID}.removeView`]);
  executed.length = 0;

  // PDF -> Markdown: the Markdown tab is in front when the PDF's leave fires.
  focus.sync(false);
  active.viewType = MARKDOWN_EDITOR;
  await elapse();
  assert.deepEqual(commands(), [`${NATIVE_OUTLINE_ID}.focus`]);

  // Markdown -> code: nothing here hides or shows anything again.
  executed.length = 0;
  active.viewType = undefined;
  focus.sync(false);
  await elapse();
  assert.deepEqual(executed, []);
  focus.dispose();
  await settle();
  assert.deepEqual(executed, []);
});

test("leaving a PDF from another sidebar container restores the native Outline when the reader comes back to the Explorer, not before", async () => {
  const { focus, screen, elapse, commands, executed } = pdfFocus();
  focus.sync(true);
  await settle();
  // The reader opens the Lumiere container, then a Backlinks row opens a note.
  screen.shown = false;
  executed.length = 0;
  focus.sync(false);
  await elapse();
  assert.deepEqual(
    executed,
    [["setContext", RESTORE_PENDING_CONTEXT, true]],
    "PDF Outline stays in the Explorer to learn when it is shown",
  );

  // A code file later, then the Explorer: PDF Outline shows there again.
  executed.length = 0;
  focus.sync(false);
  focus.outlineShown();
  await settle();
  assert.deepEqual(executed, [
    ["setContext", RESTORE_PENDING_CONTEXT, undefined],
    [`${NATIVE_OUTLINE_ID}.focus`, { preserveFocus: true }],
  ]);
  executed.length = 0;
  focus.outlineShown();
  focus.dispose();
  await settle();
  assert.deepEqual(commands(), [], "restored once");
});

test("a PDF read again before the Explorer is shown takes the pending restore over", async () => {
  const { focus, screen, elapse, commands, executed } = pdfFocus();
  focus.sync(true);
  await settle();
  screen.shown = false;
  focus.sync(false);
  await elapse();
  executed.length = 0;
  focus.sync(true);
  screen.shown = true;
  focus.outlineShown();
  await settle();
  assert.deepEqual(
    executed,
    [["setContext", RESTORE_PENDING_CONTEXT, undefined]],
    "not hidden twice",
  );
  executed.length = 0;
  focus.sync(false);
  await elapse();
  assert.deepEqual(commands(), [`${NATIVE_OUTLINE_ID}.focus`]);
  focus.dispose();
  await settle();
});

test("stopping with a restore pending clears the key and restores the native Outline", async () => {
  const { focus, screen, elapse, executed } = pdfFocus();
  focus.sync(true);
  await settle();
  screen.shown = false;
  focus.sync(false);
  await elapse();
  executed.length = 0;
  focus.dispose();
  await settle();
  assert.deepEqual(executed, [
    ["setContext", RESTORE_PENDING_CONTEXT, undefined],
    [`${NATIVE_OUTLINE_ID}.focus`, { preserveFocus: true }],
  ]);
});

test("a PDF tab in front when the leave fires is taking over, so the hide is kept for its leave", async () => {
  const { focus, executed, active, elapse, commands } = pdfFocus();
  focus.sync(true);
  await settle();
  executed.length = 0;
  focus.sync(false);
  active.viewType = PDF_LUMIERE_EDITOR;
  await elapse();
  assert.deepEqual(executed, [], "another PDF owns the swap");

  active.viewType = undefined;
  focus.sync(false);
  await elapse();
  assert.deepEqual(commands(), [`${NATIVE_OUTLINE_ID}.focus`]);
  focus.dispose();
  await settle();
});

test("dispose restores the native Outline whichever tab is in front", async () => {
  const { focus, executed, active, commands } = pdfFocus();
  focus.sync(true);
  await settle();
  executed.length = 0;
  active.viewType = MARKDOWN_EDITOR;
  focus.dispose();
  await settle();
  assert.deepEqual(commands(), [`${NATIVE_OUTLINE_ID}.focus`]);
});

// The restore runs a debounce after the reader left, and over Remote-SSH its
// commands reach the window later still: by then the reader may be typing in
// another window. Focusing a view or the active group there would pull the
// focus out of it (an editor moved into a new window lost every click), so
// the restore shows the native Outline and leaves the focus where it is.
test("restoring the native Outline leaves the keyboard focus where the reader put it", async () => {
  const { focus, executed, elapse } = pdfFocus();
  focus.sync(true);
  await settle();
  executed.length = 0;
  focus.sync(false);
  await elapse();
  assert.deepEqual(executed, [
    [`${NATIVE_OUTLINE_ID}.focus`, { preserveFocus: true }],
  ]);
  focus.dispose();
  await settle();
});

function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
