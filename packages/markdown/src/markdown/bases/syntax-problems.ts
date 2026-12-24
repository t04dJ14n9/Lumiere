import { t } from "@workshop/l10n";
import { parseExpr } from "./ast";
import type { BaseDefinition, BaseFilter, BaseViewConfig } from "./types";

export function filterExpressions(filter: BaseFilter | undefined): string[] {
  if (!filter) {
    return [];
  }
  return filter.kind === "expr"
    ? [filter.expr]
    : filter.items.flatMap(filterExpressions);
}

function syntaxError(source: string): string | undefined {
  try {
    parseExpr(source);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

/**
 * The formulas and the view's filter statements that do not parse. Such a
 * cell is empty and such a statement false, so the base has to say why.
 */
export function syntaxProblems(
  definition: BaseDefinition,
  view: BaseViewConfig,
): string[] {
  const formulas = Object.entries(definition.formulas).flatMap(
    ([name, source]) => {
      const message = syntaxError(source);
      return message ? [t('Invalid formula "{0}": {1}', name, message)] : [];
    },
  );
  const filters = [
    ...filterExpressions(definition.filters),
    ...filterExpressions(view.filters),
  ].flatMap((source) => {
    const message = syntaxError(source);
    return message ? [t('Invalid filter "{0}": {1}', source, message)] : [];
  });
  return [...formulas, ...filters];
}
