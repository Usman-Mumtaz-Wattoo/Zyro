const PERCENT_PATTERN = /^(\d{1,3})(?:\.(\d{1,2}))?$/;

/** Convert a percentage entered to at most two decimals into exact basis points. */
export function parsePercentBasisPoints(value: string): number | null {
  const match = PERCENT_PATTERN.exec(value);
  if (!match) return null;

  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const basisPoints = whole * 100 + fraction;
  return basisPoints <= 10_000 ? basisPoints : null;
}
