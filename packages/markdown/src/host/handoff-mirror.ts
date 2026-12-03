import * as vscode from "vscode";
import type { MirrorClaim } from "../plugins/cursorBridge/handoff";

/**
 * How long after a step that may open the mirror returns a tab that still
 * arrives is the handoff's. Cursor reports a prompt bar before the tab
 * events are guaranteed to have reached the extension host; a tab the reader
 * opens later is never claimed.
 */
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

/**
 * The text tabs one Chat or Edit handoff opened. Created just before the
 * handoff can open a tab: the note's text tabs that exist then are the
 * reader's, and only a tab that appears afterwards is claimed. A column
 * number cannot name the mirror (columns renumber when the reader closes an
 * earlier one), but the `Tab` object does survive that. A mirror the reader
 * drags to another group becomes a different `Tab`; it then counts as gone
 * and is left alone, since guessing which tab it became could close the
 * reader's own. VS Code reports the move as separate `opened` and `closed`
 * events, so no one event ties the two tabs together.
 */
export class TabClaim implements MirrorClaim {
  private readonly readerTabs: ReadonlySet<vscode.Tab>;
  private readonly opened: vscode.Tab[];
  private reused: vscode.Tab | undefined;
  private steps = 0;
  private lateTimer: ReturnType<typeof setTimeout> | undefined;
  private watcher: vscode.Disposable | undefined;

  /** `inherited` is the claim of an Edit this one replaces; its tabs stay claimed. */
  constructor(
    private readonly uri: string,
    inherited?: MirrorClaim,
  ) {
    this.readerTabs = new Set(textTabsOf(uri));
    this.opened = inherited instanceof TabClaim ? [...inherited.opened] : [];
  }

  async track<T>(open: () => PromiseLike<T>): Promise<T> {
    clearTimeout(this.lateTimer);
    this.steps += 1;
    this.watcher ??= vscode.window.tabGroups.onDidChangeTabs((event) => {
      this.adopt(event.opened);
      this.rememberReused();
    });
    try {
      return await open();
    } finally {
      this.steps -= 1;
      if (this.steps === 0) {
        this.rememberReused();
        this.lateTimer = setTimeout(() => this.release(), LATE_TAB_MS);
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
   * when the opening step ends (and while tab events still arrive in the
   * claim's window). Taken then, not when the Edit is armed, so it does not
   * depend on which of two timers fires first. Only to be watched for the
   * Edit's end; it is the reader's, so dismiss never closes it.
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
    await vscode.window.tabGroups.close(open.map(({ tab }) => tab));
    return place;
  }

  private rememberReused(): void {
    const active = vscode.window.tabGroups.activeTabGroup.activeTab;
    this.reused = active && this.readerTabs.has(active) ? active : undefined;
  }

  private adopt(tabs: readonly vscode.Tab[]): void {
    for (const tab of tabs) {
      if (
        isTextTabOf(tab, this.uri) &&
        !this.readerTabs.has(tab) &&
        !this.opened.includes(tab)
      ) {
        this.opened.push(tab);
      }
    }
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
