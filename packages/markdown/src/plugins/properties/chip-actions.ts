import type { PropertyScalar } from "../../markdown/properties";
import type { ValueLookup } from "./value-suggestions";

export interface ChipActions {
  editable: boolean;
  values(): PropertyScalar[] | undefined;
  value(input: HTMLElement): string | undefined;
  update(values: PropertyScalar[], refocus: boolean): boolean;
  remove(index: number, previous?: boolean): void;
  refresh(): void;
  copy(text: string): void;
  action(action: "save" | "undo" | "redo"): void;
  lookup?(): ValueLookup;
}
