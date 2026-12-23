import type { CellRange } from "../../markdown/tables/model";
import type { TableClipboard } from "./clipboard";
import type { TableGrid } from "./grid";
import type { TableKeyboard } from "./keyboard";
import type { TableSelection } from "./selection";
import type { TableToolbar } from "./toolbar";

interface TableEventTargets {
  grid: Pick<TableGrid, "root" | "scroll" | "outer">;
  signal: AbortSignal;
  selected: TableSelection;
  clipboard: TableClipboard;
  toolbar: TableToolbar;
  keyboard: TableKeyboard;
  clear(): void;
  removeLines(range: CellRange, back: boolean): boolean;
}

/** Route the pointer, key and clipboard events of one table. */
export function bindTableEvents(targets: TableEventTargets): void {
  const { selected, clipboard, toolbar, keyboard, signal } = targets;
  const { root, outer } = targets.grid;
  // A press in the note outside the table leaves it.
  outer.dom.addEventListener(
    "pointerdown",
    (event) => {
      if (
        root.isConnected &&
        event.target instanceof Node &&
        !root.contains(event.target)
      ) {
        targets.clear();
      }
    },
    { capture: true, signal },
  );
  root.addEventListener("pointerdown", (event) => {
    if (!isBesideTable(event, targets)) {
      selected.pointerDown(event);
      return;
    }
    // As in Obsidian, the caret goes to the line after the table.
    event.preventDefault();
    keyboard.leave(1);
  });
  root.addEventListener("copy", (event) => clipboard.copy(event, false));
  root.addEventListener("cut", (event) => clipboard.copy(event, true));
  root.addEventListener("paste", (event) => clipboard.paste(event));
  root.addEventListener("contextmenu", (event) => toolbar.contextMenu(event));
  root.addEventListener(
    "keydown",
    (event) => {
      clipboard.keyDown(event);
      removeOnDelete(event, targets);
      keyboard.keyDown(event);
    },
    { signal },
  );
}

/** Delete and Backspace on a grid selection of whole rows or columns. */
function removeOnDelete(
  event: KeyboardEvent,
  { selected, removeLines }: TableEventTargets,
): void {
  // The grid has the focus only while no cell is open.
  if (
    selected.range &&
    !event.defaultPrevented &&
    !event.isComposing &&
    (event.key === "Backspace" || event.key === "Delete") &&
    removeLines(selected.range, event.key === "Backspace")
  ) {
    event.preventDefault();
  }
}

/** A primary press on the table's own box, not on the grid or its controls. */
function isBesideTable(
  event: PointerEvent,
  { grid: { root, scroll } }: TableEventTargets,
): boolean {
  if (event.button !== 0 || !event.isPrimary) {
    return false;
  }
  // Below its client height the scroll box is its scrollbar.
  return (
    event.target === root ||
    (event.target === scroll && event.offsetY < scroll.clientHeight)
  );
}
