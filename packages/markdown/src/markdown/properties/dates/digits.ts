let digitValues: ReadonlyMap<string, number> | undefined;

/** The ten digits of every numbering system, as the platform writes them. */
function platformDigits(): Map<string, number> {
  const values = new Map<string, number>();
  for (const numberingSystem of Intl.supportedValuesOf("numberingSystem")) {
    const format = new Intl.NumberFormat("en", { numberingSystem });
    const digits = Array.from({ length: 10 }, (_, value) =>
      format.format(value),
    );
    // Some systems spell numbers with letters, which are not digits.
    if (digits.every((digit) => /^\p{Nd}$/u.test(digit))) {
      digits.forEach((digit, value) => values.set(digit, value));
    }
  }
  return values;
}

/** A decimal digit of any script (full-width ones too), as 0-9. */
export function digitValue(char: string): number | undefined {
  // Read at the first typed character: a note opens without it.
  digitValues ??= platformDigits();
  return digitValues.get(char);
}
