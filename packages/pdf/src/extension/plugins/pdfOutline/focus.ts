/** Built-in Explorer Outline view (`IOutlinePane.Id`). */
export const NATIVE_OUTLINE_ID = "outline";

/** Lumiere PDF custom editor view type. */
export const PDF_LUMIERE_EDITOR = "lumiere.pdf.viewer";

/**
 * Delay before restoring the native Outline after leaving a Lumiere PDF
 * editor. Lets another PDF tab take over without flashing Outline.
 */
export const LEAVE_RESTORE_MS = 120;

/**
 * True while the native Outline waits to be restored the next time the
 * Explorer is shown. PDF Outline's `when` includes it, so the view stays in
 * the Explorer and its becoming visible says the Explorer is back.
 */
export const RESTORE_PENDING_CONTEXT =
  "lumiere.pdf.nativeOutlineRestorePending";

export type OutlineFocusExecute = (
  command: string,
  ...args: unknown[]
) => Thenable<unknown>;

export type OutlineFocusSchedule = (
  run: () => void,
  ms: number,
) => { dispose: () => void };

export type OutlineFocusOptions = {
  execute: OutlineFocusExecute;
  /**
   * Whether PDF Outline is on screen: in the Explorer, which is the
   * sidebar's container, and not collapsed. It is how this module learns the
   * Explorer is the container shown, without bringing it up.
   */
  isOutlineShown?: () => boolean;
  /**
   * Active tab's custom editor viewType, if any. A PDF tab already in front
   * when the leave timer fires is taking over: the swap goes on.
   */
  activeCustomEditorViewType?: () => string | undefined;
  /** This product's custom editor id (defaults to Lumiere PDF). */
  ownEditorViewType?: string;
  leaveDelayMs?: number;
  schedule?: OutlineFocusSchedule;
};

type FocusState = {
  engaged: boolean;
  /** The native Outline was hidden here and has not been restored yet. */
  nativeHidden: boolean;
  /**
   * The reader left a PDF from another sidebar container: restoring then
   * would bring the Explorer up over where they are, so it waits for them to
   * come back to the Explorer.
   */
  restorePending: boolean;
  leave: { dispose: () => void } | undefined;
};

type ResolvedFocus = {
  execute: OutlineFocusExecute;
  isOutlineShown: () => boolean;
  activeViewType: () => string | undefined;
  ownEditorViewType: string;
  leaveDelayMs: number;
  schedule: OutlineFocusSchedule;
};

/**
 * One-shot sidebar swap while a Lumiere PDF custom editor is active: PDF
 * Outline replaces the native Outline, which comes back on leave (debounced
 * for a PDF tab taking over from another). Markdown Outline lives in the
 * Lumiere container and takes no part: leaving a PDF for a note restores the
 * native Outline like leaving it for code.
 *
 * It never changes which sidebar container is shown on the way in. PDF
 * Outline is a view of the Explorer, and VS Code's `<view>.focus` command
 * reveals the view's container: a PDF opened from Search or Quick Open
 * swapped the Search view for the Explorer. So the view is never asked for;
 * it shows itself wherever the Explorer is the container. The native Outline
 * is hidden once it does: `outline.removeView` only acts while the Explorer
 * is the container shown, so asking before that would do nothing. It is
 * restored only if it was hidden. Left from another sidebar container (a
 * Backlinks row in the Lumiere container opened a note), it is restored when
 * the reader next shows the Explorer, not at once: that would bring the
 * Explorer up over the container they are in.
 */
export function createOutlineFocus(options: OutlineFocusOptions): {
  sync: (pdfActive: boolean) => void;
  /** PDF Outline has just become visible. */
  outlineShown: () => void;
  dispose: () => void;
} {
  const resolved = resolveOptions(options);
  const state: FocusState = {
    engaged: false,
    nativeHidden: false,
    restorePending: false,
    leave: undefined,
  };
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (task: () => Promise<void>): void => {
    queue = queue.then(task, task);
  };

  return {
    sync(pdfActive) {
      if (pdfActive) {
        enterFocus(state, resolved, enqueue);
        return;
      }
      scheduleLeave(state, resolved, enqueue);
    },
    outlineShown() {
      if (state.engaged) {
        hideNativeOutline(state, resolved, enqueue);
        return;
      }
      if (state.restorePending) {
        setRestorePending(state, false, resolved.execute);
        state.nativeHidden = false;
        enqueue(async () => {
          await restoreNativeOutline("leave", resolved.execute);
        });
      }
    },
    dispose() {
      state.leave?.dispose();
      state.leave = undefined;
      state.engaged = false;
      if (state.restorePending) {
        setRestorePending(state, false, resolved.execute);
      }
      if (!state.nativeHidden) {
        return;
      }
      state.nativeHidden = false;
      enqueue(async () => {
        await restoreNativeOutline("dispose", resolved.execute);
      });
    },
  };
}

function resolveOptions(options: OutlineFocusOptions): ResolvedFocus {
  return {
    execute: options.execute,
    isOutlineShown: () => options.isOutlineShown?.() ?? false,
    activeViewType: () => options.activeCustomEditorViewType?.(),
    ownEditorViewType: options.ownEditorViewType ?? PDF_LUMIERE_EDITOR,
    leaveDelayMs: options.leaveDelayMs ?? LEAVE_RESTORE_MS,
    schedule: options.schedule ?? defaultSchedule,
  };
}

function enterFocus(
  state: FocusState,
  options: ResolvedFocus,
  enqueue: (task: () => Promise<void>) => void,
): void {
  state.leave?.dispose();
  state.leave = undefined;
  if (state.engaged) {
    return;
  }
  state.engaged = true;
  if (state.restorePending) {
    setRestorePending(state, false, options.execute);
  }
  // The editor can become active after its Outline is already on screen.
  if (options.isOutlineShown()) {
    hideNativeOutline(state, options, enqueue);
  }
}

/** Hide the native Outline, once, now that the Explorer is known to show. */
function hideNativeOutline(
  state: FocusState,
  options: ResolvedFocus,
  enqueue: (task: () => Promise<void>) => void,
): void {
  if (state.nativeHidden) {
    return;
  }
  state.nativeHidden = true;
  enqueue(async () => {
    await options.execute(`${NATIVE_OUTLINE_ID}.removeView`);
  });
}

function scheduleLeave(
  state: FocusState,
  options: ResolvedFocus,
  enqueue: (task: () => Promise<void>) => void,
): void {
  if (!state.engaged || state.leave) {
    return;
  }
  // Asked now, before the view hides: VS Code hides it only after it has seen
  // the context key of the PDF going, so this says where the reader was.
  const inExplorer = options.isOutlineShown();
  state.leave = options.schedule(() => {
    state.leave = undefined;
    if (options.activeViewType() === options.ownEditorViewType) {
      return;
    }
    state.engaged = false;
    if (!state.nativeHidden) {
      return;
    }
    if (!inExplorer) {
      setRestorePending(state, true, options.execute);
      return;
    }
    state.nativeHidden = false;
    enqueue(async () => {
      await restoreNativeOutline("leave", options.execute);
    });
  }, options.leaveDelayMs);
}

function setRestorePending(
  state: FocusState,
  pending: boolean,
  execute: OutlineFocusExecute,
): void {
  state.restorePending = pending;
  void Promise.resolve(
    execute("setContext", RESTORE_PENDING_CONTEXT, pending || undefined),
  ).catch(() => undefined);
}

async function restoreNativeOutline(
  reason: "leave" | "dispose",
  execute: OutlineFocusExecute,
): Promise<void> {
  try {
    // `preserveFocus` shows the view without focusing it. The Outline is in
    // the main window's sidebar, and this debounced restore lands (later
    // still over a remote extension host) after the reader has moved on,
    // possibly into an editor in another window: focusing the view, then the
    // active editor group, would take the focus from wherever that is. The
    // view still brings up the Explorer; only the native Outline this module
    // hid is worth that.
    await execute(`${NATIVE_OUTLINE_ID}.focus`, {
      preserveFocus: true,
    });
  } catch (error) {
    // Dispose runs while the extension stops; the queued restore can land
    // after VS Code has stopped taking commands from it.
    if (reason === "dispose") {
      return;
    }
    throw error;
  }
}

function defaultSchedule(run: () => void, ms: number): { dispose: () => void } {
  const timer = setTimeout(run, ms);
  return { dispose: () => clearTimeout(timer) };
}
