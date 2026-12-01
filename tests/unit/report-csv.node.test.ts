import assert from "node:assert/strict";
import test from "node:test";
import { csvCell, csvEscape } from "../../src/features/reports/csv.ts";

test("CSV neutralises spreadsheet formulas and quotes special characters", () => {
  assert.equal(csvEscape("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvEscape("+92 300"), "'+92 300");
  assert.equal(csvEscape("-5"), "-5");
  assert.equal(csvEscape("a,b"), "\"a,b\"");
  assert.equal(csvEscape("plain"), "plain");
});

test("CSV money is exact rupees with two decimals", () => {
  assert.equal(csvCell({ total_minor: 1377699 }, "total_minor"), "13776.99");
  assert.equal(csvCell({ total_minor: 5 }, "total_minor"), "0.05");
  assert.equal(csvCell({ orders: 4 }, "orders"), "4");
});
