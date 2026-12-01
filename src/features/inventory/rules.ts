export const MAX_STOCK = 1_000_000_000n;

export function parseStockAdjustment(input: string): bigint {
  if (!/^-?[1-9]\d{0,9}$/.test(input)) throw new RangeError("Enter a non-zero whole number");
  const delta = BigInt(input);
  if (delta > MAX_STOCK || delta < -MAX_STOCK) throw new RangeError("Adjustment is too large");
  return delta;
}

/** Mirrors database bounds for immediate validation; SQL remains authoritative. */
export function stockAfterAdjustment(current: bigint, delta: bigint): bigint {
  if (current < 0n || current > MAX_STOCK || delta === 0n || delta > MAX_STOCK || delta < -MAX_STOCK) {
    throw new RangeError("Invalid stock adjustment");
  }
  const next = current + delta;
  if (next < 0n) throw new RangeError("Insufficient stock");
  if (next > MAX_STOCK) throw new RangeError("Stock limit exceeded");
  return next;
}
