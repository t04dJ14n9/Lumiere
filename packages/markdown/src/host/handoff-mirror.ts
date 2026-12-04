import * as vscode from "vscode";
import type { MirrorClaim } from "../plugins/cursorBridge/handoff";

/** A late tab can keep Edit alive, but cannot be identified as ours to close. */
const LATE_TAB_MS = 500;

/** Where a mirror sits and whether the reader is looking at it. */
export interface MirrorPlace {
  readonly viewColumn: vscode.ViewColumn;
  /** The mirror is its group's active tab. */
  readonly shown: boolean;
  /** …and that group is the active one. */
  readonly focused: boolean;
}

interface OpenTab {
  readonly group: vscode.TabGroup;
  readonly tab: vscode.Tab;
}

/** Count distinct candidates across the whole step, even in separate events. */
function observeOpening(uri: string) {
  const before = new Set(textTabsOf(uri));
  const candidates = new Set<vscode.Tab>();
  const observe = (tabs: readonly vscode.Tab[]) => {
    for (const tab of tabs) {
      if (!before.has(tab) && isTextTabOf(tab, uri)) {
        candidates.add(tab);
      }
    }
  };
  const watcher = vscode.window.tabGroups.onDidChangeTabs(({ opened }) =>
    observe(opened),
  );
  return {
    watcher,
    result() {
      const after = textTabsOf(uri);
      observe(after); // A tab can be present before its open event is delivered.
      // A moved or rebuilt reader tab also has a new identity. Don't guess.
      const unambiguous =
        candidates.size === 1 &&
        [...before].every((tab) => after.includes(tab));
      const active = vscode.window.tabGroups.activeTabGroup.activeTab;
      return {
        candidate: unambiguous ? [...candidates][0] : undefined,
        reused: active && before.has(active) ? active : undefined,
        sawNewTab: candidates.size > 0,
      };
    },
  };
}

/**
 * The text tabs one Chat or Edit handoff opened. Created just before the
 * handoff can open a tab: only a single new tab identified during each
 * opening step is claimed. A column
 * number cannot name the mirror (columns renumber when the reader closes an
 * earlier one), but the `Tab` object does survive that. A mirror the reader
 * drags to another group becomes a different `Tab`; it then counts as gone
 * and is left alone, since guessing which tab it became could close the
 * reader's own. VS Code reports the move as separate `opened` and `closed`
 * events, so no one event ties the two tabs together.
 */
export class TabClaim implements MirrorClaim {
  private readonly opened: vscode.Tab[];
  private reused: vscode.Tab | undefined;
  private lateTimer: ReturnType<typeof setTimeout> | undefined;
  private watcher: vscode.Disposable | undefined;

  /** `inherited` is the claim of an Edit this one replaces; its tabs stay claimed. */
  constructor(
    private readonly uri: string,
    inherited?: MirrorClaim,
  ) {
    this.opened = inherited instanceof TabClaim ? [...inherited.opened] : [];
  }

  async track<T>(
    open: () => PromiseLike<T>,
    shownColumn?: (result: T) => number | undefined,
  ): Promise<T> {
    this.release();
    const opening = observeOpening(this.uri);
    this.watcher = opening.watcher;
    let column: number | undefined;
    try {
      const result = await open();
      column = shownColumn?.(result);
      return result;
    } finally {
      if (this.watcher === opening.watcher) {
        this.release();
        const { candidate, reused, sawNewTab } = opening.result();
        this.reused = reused;
        if (
          candidate &&
          (!shownColumn || column === candidate.group.viewColumn)
        ) {
          this.opened.push(candidate);
        } else if (!sawNewTab && !reused && !this.isOpen()) {
          this.watchLateTab();
        }
      }
    }
  }

  release(): void {
    clearTimeout(this.lateTimer);
    this.lateTimer = undefined;
    this.watcher?.dispose();
    this.watcher = undefined;
  }

  /** Whether this handoff opened `tab`, open or not. */
  owns(tab: vscode.Tab): boolean {
    return this.opened.includes(tab);
  }

  /** Whether a tab this handoff opened is still open. */
  isOpen(): boolean {
    return this.openTabs().length > 0;
  }

  /**
   * When this handoff opened no tab, the reader's own text tab the Edit runs
   * in: the one `show()` revealed or Cursor reused, which is the active tab
   * when the opening step ends, or a tab reported just afterwards. Only to
   * be watched for the Edit's end; dismiss never closes it.
   */
  reusedTab(): vscode.Tab | undefined {
    return this.opened.length === 0 ? this.reused : undefined;
  }

  /** The newest claimed tab that is still open, or undefined once none is. */
  place(): MirrorPlace | undefined {
    const newest = this.openTabs().at(-1);
    return newest && placeOf(newest);
  }

  /**
   * Close every claimed tab that is still open, and say where the newest was.
   * A tab that is gone (the reader closed or moved it) is skipped: closing a
   * tab VS Code no longer has throws.
   */
  async close(): Promise<MirrorPlace | undefined> {
    const open = this.openTabs();
    const newest = open.at(-1);
    if (!newest) {
      return undefined;
    }
    const place = placeOf(newest);
    await vscode.window.tabGroups.close(
      open.map(({ tab }) => tab),
      true,
    );
    return place;
  }

  private watchLateTab(): void {
    const late = new Set<vscode.Tab>();
    this.watcher = vscode.window.tabGroups.onDidChangeTabs(({ opened }) => {
      for (const tab of opened) {
        if (isTextTabOf(tab, this.uri)) {
          late.add(tab);
        }
      }
      this.reused = late.size === 1 ? [...late][0] : undefined;
    });
    this.lateTimer = setTimeout(() => this.release(), LATE_TAB_MS);
  }

  private openTabs(): OpenTab[] {
    const groups = vscode.window.tabGroups.all;
    return this.opened.flatMap((tab) => {
      const group = groups.find((candidate) => candidate.tabs.includes(tab));
      return group ? [{ group, tab }] : [];
    });
  }
}

function placeOf({ group, tab }: OpenTab): MirrorPlace {
  const shown = group.activeTab === tab;
  return {
    viewColumn: group.viewColumn,
    shown,
    focused: shown && group === vscode.window.tabGroups.activeTabGroup,
  };
}

function isTextTabOf(tab: vscode.Tab, uri: string): boolean {
  return (
    tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri
  );
}

function textTabsOf(uri: string): vscode.Tab[] {
  return vscode.window.tabGroups.all.flatMap((group) =>
    group.tabs.filter((tab) => isTextTabOf(tab, uri)),
  );
}
