import { t } from "@workshop/l10n";
import { BaseError } from "./errors";
import { functionTable } from "./functions";
import { bool, num, str, type RuntimeVal } from "./values";

/** Halves go up; a negative count of digits rounds to a whole number. */
function round(value: number, digits: RuntimeVal | undefined): number {
  const places = digits?.kind === "number" ? Math.max(0, digits.value) : 0;
  const factor = 10 ** Math.trunc(places);
  return Math.round(value * factor) / factor;
}

export const NUMBER_FUNCTIONS = functionTable<number>({
  abs: { run: (value) => num(Math.abs(value)) },
  ceil: { run: (value) => num(Math.ceil(value)) },
  floor: { run: (value) => num(Math.floor(value)) },
  round: {
    params: [["digits", "number"]],
    required: 0,
    run: (value, [digits]) => num(round(value, digits)),
  },
  toFixed: {
    params: [["precision", "number"]],
    run: (value, [precision]) => {
      const digits = precision!.kind === "number" ? precision!.value : 0;
      if (!(digits >= 0 && digits <= 100)) {
        throw new BaseError(
          t("toFixed() digits argument must be between 0 and 100"),
        );
      }
      return str(value.toFixed(digits));
    },
  },
  isEmpty: { run: () => bool(false) },
});
