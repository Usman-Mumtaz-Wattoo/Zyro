/** Pure helpers shared by the POS screen. No imports, so they can be unit-tested with node --test. */
export type CouponTerms = { kind: "percent" | "fixed"; value: number; minSubtotalMinor: number; maxDiscountMinor: number | null };

/** Mirrors private.coupon_discount / coupon_problem. The database repeats this check at checkout and is authoritative. */
export function couponDiscount(terms: CouponTerms, baseMinor: bigint): bigint {
  if (baseMinor <= 0n || baseMinor < BigInt(terms.minSubtotalMinor)) return 0n;
  const raw = terms.kind === "percent" ? (baseMinor * BigInt(terms.value)) / 10000n : BigInt(terms.value);
  let d = raw < baseMinor ? raw : baseMinor;
  if (terms.maxDiscountMinor !== null && d > BigInt(terms.maxDiscountMinor)) d = BigInt(terms.maxDiscountMinor);
  return d;
}

export type Tender = { method: "cash"; amountMinor: string; receivedMinor: string } | { method: "card"; amountMinor: string };

/** Build the payments array sent to complete_sale_split. Returns null when the entered amounts are not valid for the invoice total. */
export function buildTenders(mode: "cash" | "card" | "split", total: bigint, cashPortion: bigint | null, cashReceived: bigint | null): Tender[] | null {
  if (total <= 0n) return null;
  if (mode === "card") return [{ method: "card", amountMinor: total.toString() }];
  if (mode === "cash") {
    const received = cashReceived ?? total;
    return received >= total ? [{ method: "cash", amountMinor: total.toString(), receivedMinor: received.toString() }] : null;
  }
  if (cashPortion === null || cashPortion <= 0n || cashPortion >= total) return null;
  const received = cashReceived ?? cashPortion;
  if (received < cashPortion) return null;
  return [{ method: "cash", amountMinor: cashPortion.toString(), receivedMinor: received.toString() }, { method: "card", amountMinor: (total - cashPortion).toString() }];
}

/** The card tax rate applies only when the whole invoice is paid by card. Any cash tender uses the cash rate. */
export const taxMethod = (mode: "cash" | "card" | "split"): "cash" | "card" => (mode === "card" ? "card" : "cash");
