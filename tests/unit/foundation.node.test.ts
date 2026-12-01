import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateInvoice, calculateChange, parseMoney, formatMoney } from "../../src/lib/money/calculate.ts";
import { hasPermission } from "../../src/lib/permissions/index.ts";
import { parseStockAdjustment, stockAfterAdjustment } from "../../src/features/inventory/rules.ts";

test("goods use 18% FBR GST without an automatic POS fee", () => {
  assert.equal(calculateInvoice([{ unitPrice: 100000n, quantity: 1n }], "cash").total, 118000n);
});
test("goods GST stays 18% for card payments", () => {
  assert.equal(calculateInvoice([{ unitPrice: 100000n, quantity: 1n }], "card").total, 118000n);
});
test("POS fee remains zero until explicitly configured", () => {
  const result = calculateInvoice([{ unitPrice: 50000n, quantity: 1n }, { unitPrice: 25000n, quantity: 2n }], "cash");
  assert.equal(result.invoiceCharge, 0n);
  assert.equal(result.total, 118000n);
});
test("discount precedes tax", () => {
  const result = calculateInvoice([{ unitPrice: 100000n, quantity: 1n }], "cash", 10000n);
  assert.equal(result.tax, 16200n);
  assert.equal(result.total, 106200n);
});
test("tax rounds half up to one minor unit", () => {
  assert.equal(calculateInvoice([{ unitPrice: 1n, quantity: 1n }], "cash", 0n, { praBasisPoints: 5000n, cashBasisPoints: 5000n, cardBasisPoints: 0n, invoiceCharge: 0n }).tax, 1n);
});
test("decimal parsing never uses binary float", () => {
  assert.equal(parseMoney("1000.01"), 100001n);
  assert.equal(parseMoney("0.1"), 10n);
  assert.equal(formatMoney(100001n), "PKR 1,000.01");
  for (const invalid of ["-1", "1.001", "1e3", "NaN", "", " 1", "99999999999"]) assert.throws(() => parseMoney(invalid));
});
test("reject invalid quantities, discounts, empty invoices and overflowing totals", () => {
  assert.throws(() => calculateInvoice([], "cash"));
  assert.throws(() => calculateInvoice([{ unitPrice: 100n, quantity: 0n }], "cash"));
  assert.throws(() => calculateInvoice([{ unitPrice: -1n, quantity: 1n }], "cash"));
  assert.throws(() => calculateInvoice([{ unitPrice: 100n, quantity: 1n }], "cash", 101n));
  assert.throws(() => calculateInvoice([{ unitPrice: 999999999999n, quantity: 2n }], "cash"));
});
test("cash change rejects underpayment", () => {
  assert.equal(calculateChange(116100n, 120000n), 3900n);
  assert.throws(() => calculateChange(116100n, 100000n));
});
test("permissions deny unknown roles and cashier administration", () => {
  assert.equal(hasPermission("CASHIER", "pos.sell"), true);
  assert.equal(hasPermission("CASHIER", "sales.refund"), false);
  assert.equal(hasPermission("MANAGER", "staff.write"), false);
  assert.equal(hasPermission("OWNER", "staff.write"), true);
  assert.equal(hasPermission("SUPER_ADMIN", "pos.sell"), false);
  assert.equal(hasPermission("toString", "pos.sell"), false);
});

test("stock adjustments accept signed whole units only", () => {
  assert.equal(parseStockAdjustment("10"), 10n);
  assert.equal(parseStockAdjustment("-2"), -2n);
  for (const value of ["0", "-0", "1.5", "1e3", " 2", "+2", "01", "1000000001", "-1000000001", "NaN"]) {
    assert.throws(() => parseStockAdjustment(value), value);
  }
});
test("stock bounds reject negative inventory and excessive quantities", () => {
  assert.equal(stockAfterAdjustment(0n, 10n), 10n);
  assert.equal(stockAfterAdjustment(10n, -10n), 0n);
  assert.equal(stockAfterAdjustment(999999999n, 1n), 1000000000n);
  assert.throws(() => stockAfterAdjustment(10n, -11n));
  assert.throws(() => stockAfterAdjustment(1000000000n, 1n));
  assert.throws(() => stockAfterAdjustment(1n, 0n));
});
test("cashiers and accountants cannot change catalog or stock", () => {
  for (const role of ["CASHIER", "ACCOUNTANT", "UNKNOWN"]) {
    assert.equal(hasPermission(role, "catalog.write"), false);
    assert.equal(hasPermission(role, "inventory.write"), false);
  }
  for (const role of ["OWNER", "MANAGER", "INVENTORY_MANAGER"]) {
    assert.equal(hasPermission(role, "catalog.write"), true);
    assert.equal(hasPermission(role, "inventory.write"), true);
  }
});

