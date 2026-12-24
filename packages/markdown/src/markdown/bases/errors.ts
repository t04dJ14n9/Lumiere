import { t } from "@workshop/l10n";

/** A formula or filter that cannot be evaluated; its message is shown. */
export class BaseError extends Error {}

/** An expression that does not parse: it reads as empty wherever it is used. */
export class BaseSyntaxError extends BaseError {}

export function parseError(position: number): BaseSyntaxError {
  return new BaseSyntaxError(
    t("Unable to parse formula. (position {0})", position),
  );
}

export function missingFunction(name: string, type?: string): BaseError {
  return new BaseError(
    type === undefined
      ? t('Cannot find function "{0}"', name)
      : t('Cannot find function "{0}" on type {1}', name, type),
  );
}

export function missingField(name: string, type: string): BaseError {
  return new BaseError(t('Cannot find "{0}" on type {1}', name, type));
}

export function argumentCount(name: string, tooFew: boolean): BaseError {
  return new BaseError(
    tooFew
      ? t('Cannot call function "{0}", not enough arguments.', name)
      : t('Cannot call function "{0}", too many arguments.', name),
  );
}

export function argumentType(
  name: string,
  parameter: string,
  expected: { expected: string; given: string },
): BaseError {
  return new BaseError(
    t(
      'Type error in "{0}", parameter "{1}". Expected {2}, given {3}.',
      name,
      parameter,
      expected.expected,
      expected.given,
    ),
  );
}

export function badOperator(left: string, right: string): BaseError {
  return new BaseError(t("Invalid operator between {0} and {1}", left, right));
}
