import test from "node:test";
import assert from "node:assert/strict";
import { buildTenders, couponDiscount, taxMethod } from "../../src/features/pos/pricing.ts";

test("percent coupon floors and respects max and minimum", () => {
  assert.equal(couponDiscount({ kind: "percent", value: 1000, minSubtotalMinor: 0, maxDiscountMinor: null }, 20000n), 2000n);
  assert.equal(couponDiscount({ kind: "percent", value: 1000, minSubtotalMinor: 0, maxDiscountMinor: 1500 }, 20000n), 1500n);
  assert.equal(couponDiscount({ kind: "percent", value: 1000, minSubtotalMinor: 30000, maxDiscountMinor: null }, 20000n), 0n);
  assert.equal(couponDiscount({ kind: "percent", value: 333, minSubtotalMinor: 0, maxDiscountMinor: null }, 1001n), 33n);
});
test("fixed coupon never exceeds the base", () => {
  assert.equal(couponDiscount({ kind: "fixed", value: 5000, minSubtotalMinor: 0, maxDiscountMinor: null }, 3000n), 3000n);
  assert.equal(couponDiscount({ kind: "fixed", value: 500, minSubtotalMinor: 0, maxDiscountMinor: null }, 3000n), 500n);
});
test("tenders: cash, card and split are validated", () => {
  assert.deepEqual(buildTenders("card", 1000n, null, null), [{ method: "card", amountMinor: "1000" }]);
  assert.deepEqual(buildTenders("cash", 1000n, null, 1500n), [{ method: "cash", amountMinor: "1000", receivedMinor: "1500" }]);
  assert.equal(buildTenders("cash", 1000n, null, 999n), null);
  assert.deepEqual(buildTenders("split", 1000n, 400n, null), [{ method: "cash", amountMinor: "400", receivedMinor: "400" }, { method: "card", amountMinor: "600" }]);
  assert.equal(buildTenders("split", 1000n, 1000n, null), null);
  assert.equal(buildTenders("split", 1000n, 0n, null), null);
  assert.equal(buildTenders("split", 1000n, 400n, 300n), null);
  assert.equal(buildTenders("cash", 0n, null, null), null);
});
test("card rate only when everything is paid by card", () => {
  assert.equal(taxMethod("card"), "card"); assert.equal(taxMethod("cash"), "cash"); assert.equal(taxMethod("split"), "cash");
});
