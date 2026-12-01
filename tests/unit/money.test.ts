import { describe, expect, it } from "vitest";
import { calculateInvoice, parseMoney } from "../../src/lib/money/calculate";
import { parsePercentBasisPoints } from "../../src/features/settings/tax";
describe("financial rules", () => {
  it.each([["cash", 118000n], ["card", 118000n]] as const)("calculates %s tax", (method, expected) => {
    expect(calculateInvoice([{ unitPrice: parseMoney("1000"), quantity: 1n }], method).total).toBe(expected);
  });

  const mixedLines = [
    { unitPrice: 10000n, quantity: 1n, taxClassification: "goods" as const },
    { unitPrice: 5000n, quantity: 1n, taxClassification: "service" as const },
    { unitPrice: 2500n, quantity: 1n, taxClassification: "exempt" as const },
  ];
  const mixedConfig = { cashBasisPoints: 1600n, cardBasisPoints: 800n, invoiceCharge: 100n, praBasisPoints: 1000n };
  it.each([
    ["both disabled", false, false, 17500n],
    ["PRA only", false, true, 18300n],
    ["FBR only", true, false, 18600n],
    ["both enabled", true, true, 19400n],
  ] as const)("calculates mixed classifications with %s", (_label, fbrEnabled, praEnabled, expected) => {
    const invoice = calculateInvoice(mixedLines, "cash", 0n, { ...mixedConfig, fbrEnabled, praEnabled });
    expect(invoice.total).toBe(expected);
    expect(invoice.fbrTax).toBe(fbrEnabled ? 1000n : 0n);
    expect(invoice.praTax).toBe(praEnabled ? 800n : 0n);
    expect(invoice.invoiceCharge).toBe(fbrEnabled ? 100n : 0n);
  });

  it("uses the card PRA rate while keeping FBR GST unchanged", () => {
    const invoice = calculateInvoice(mixedLines, "card", 0n, { ...mixedConfig, fbrEnabled: true, praEnabled: true });
    expect(invoice.fbrTax).toBe(1000n);
    expect(invoice.praTax).toBe(400n);
    expect(invoice.total).toBe(19000n);
  });

  it("keeps the invoice discount allocation and tax split in minor units", () => {
    const invoice = calculateInvoice([
      { unitPrice: 10000n, quantity: 1n, taxClassification: "goods" },
      { unitPrice: 10000n, quantity: 1n, taxClassification: "service" },
    ], "cash", 1000n, { ...mixedConfig, fbrEnabled: true, praEnabled: true });
    expect(invoice.fbrTaxable).toBe(9500n);
    expect(invoice.praTaxable).toBe(9500n);
    expect(invoice.fbrTax).toBe(950n);
    expect(invoice.praTax).toBe(1520n);
    expect(invoice.total).toBe(21570n);
  });

  it("assigns discount rounding residuals to the largest taxable class remainder", () => {
    const invoice = calculateInvoice([
      { unitPrice: 1n, quantity: 1n, taxClassification: "goods" },
      { unitPrice: 1n, quantity: 1n, taxClassification: "service" },
    ], "cash", 1n, { cashBasisPoints: 10000n, cardBasisPoints: 0n, invoiceCharge: 0n, praBasisPoints: 10000n });
    expect(invoice.taxable).toBe(1n);
    expect(invoice.fbrTaxable + invoice.praTaxable).toBe(1n);
    expect(invoice.fbrTaxable).toBe(1n);
    expect(invoice.praTaxable).toBe(0n);
  });

  it.each([["0.29", 29], ["0.57", 57], ["1.15", 115], ["12.34", 1234], ["100", 10000]] as const)(
    "parses %s percent exactly into basis points",
    (input, expected) => expect(parsePercentBasisPoints(input)).toBe(expected),
  );
  it.each(["100.01", "101", "1.234", "-1", "abc"])(
    "rejects invalid percentage %s",
    (input) => expect(parsePercentBasisPoints(input)).toBeNull(),
  );
});

