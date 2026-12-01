export type PaymentMethod = "cash" | "card";
export type TaxConfig = {
  cashBasisPoints: bigint;
  cardBasisPoints: bigint;
  invoiceCharge: bigint;
  fbrEnabled?: boolean;
  praEnabled?: boolean;
  praBasisPoints?: bigint;
};
export const DEFAULT_TAX: Readonly<TaxConfig> = Object.freeze({
  cashBasisPoints: 1600n, cardBasisPoints: 800n, invoiceCharge: 0n,
  fbrEnabled: true, praEnabled: true, praBasisPoints: 1800n,
});
export type TaxClassification = "goods" | "service" | "exempt";
export type Line = { unitPrice: bigint; quantity: bigint; taxClassification?: TaxClassification };
const MAX_MINOR = 999_999_999_999n;

function allocateTaxableBases(goods: bigint, services: bigint, exempt: bigint, discount: bigint) {
  const subtotal = goods + services + exempt;
  if (subtotal === 0n) return { goods: 0n, services: 0n, exempt: 0n };
  const taxable = subtotal - discount;
  const goodsNumerator = goods * taxable;
  const servicesNumerator = services * taxable;
  const exemptNumerator = exempt * taxable;
  const bases = {
    goods: goodsNumerator / subtotal,
    services: servicesNumerator / subtotal,
    exempt: exemptNumerator / subtotal,
  };
  const remainders = {
    goods: goodsNumerator % subtotal,
    services: servicesNumerator % subtotal,
    exempt: exemptNumerator % subtotal,
  };
  let residual = taxable - bases.goods - bases.services - bases.exempt;
  while (residual > 0n) {
    const winner = (Object.keys(remainders) as Array<keyof typeof remainders>)
      .reduce((best, key) => remainders[key] > remainders[best] ? key : best, "goods");
    bases[winner] += 1n;
    remainders[winner] = -1n;
    residual -= 1n;
  }
  return bases;
}

function amount(value: bigint, name: string) {
  if (typeof value !== "bigint" || value < 0n || value > MAX_MINOR) throw new RangeError(`Invalid ${name}`);
}

/** Parse decimal PKR without passing through floating point. */
export function parseMoney(value: string): bigint {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) throw new RangeError("Use a non-negative amount with at most two decimal places");
  const [whole, fraction = ""] = value.split(".");
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  amount(result, "amount");
  return result;
}

export function formatMoney(value: bigint): string {
  amount(value, "amount");
  return `PKR ${(value / 100n).toLocaleString("en-PK")}.${(value % 100n).toString().padStart(2, "0")}`;
}

/** UI estimate only. Checkout must independently calculate from locked database rows.
 * Discounts precede tax. Tax rounds half up once on the invoice taxable base.
 */
export function calculateInvoice(lines: readonly Line[], method: PaymentMethod, discount = 0n, config: TaxConfig = DEFAULT_TAX) {
  if (lines.length === 0 || lines.length > 200) throw new RangeError("An invoice requires 1–200 lines");
  if (method !== "cash" && method !== "card") throw new RangeError("Unsupported payment method");
  amount(discount, "discount");
  amount(config.invoiceCharge, "invoice charge");
  const praRate = config.praBasisPoints ?? 0n;
  for (const rate of [config.cashBasisPoints, config.cardBasisPoints, praRate]) {
    if (typeof rate !== "bigint" || rate < 0n || rate > 10000n) throw new RangeError("Invalid tax rate");
  }
  let subtotal = 0n;
  let goodsSubtotal = 0n;
  let servicesSubtotal = 0n;
  for (const line of lines) {
    amount(line.unitPrice, "price");
    if (typeof line.quantity !== "bigint" || line.quantity <= 0n || line.quantity > 1_000_000n) throw new RangeError("Invalid quantity");
    const lineSubtotal = line.unitPrice * line.quantity;
    subtotal += lineSubtotal;
    const classification = line.taxClassification ?? "goods";
    if (classification === "goods") goodsSubtotal += lineSubtotal;
    else if (classification === "service") servicesSubtotal += lineSubtotal;
    else if (classification !== "exempt") throw new RangeError("Invalid tax classification");
  }
  amount(subtotal, "subtotal");
  if (discount > subtotal) throw new RangeError("Discount exceeds subtotal");
  const taxable = subtotal - discount;
  const basisPoints = method === "card" ? config.cardBasisPoints : config.cashBasisPoints;
  const fbrBasisPoints = config.fbrEnabled === false ? 0n : praRate;
  const effectivePraBasisPoints = config.praEnabled === false ? 0n : basisPoints;
  // Largest-remainder allocation keeps the class bases exact and avoids
  // assigning a rounded penny to an exempt bucket when no such item exists.
  const taxBases = allocateTaxableBases(goodsSubtotal, servicesSubtotal, subtotal - goodsSubtotal - servicesSubtotal, discount);
  const fbrTaxable = taxBases.goods;
  const praTaxable = taxBases.services;
  const fbrTax = (fbrTaxable * fbrBasisPoints + 5000n) / 10000n;
  const praTax = (praTaxable * effectivePraBasisPoints + 5000n) / 10000n;
  const tax = fbrTax + praTax;
  const invoiceCharge = config.fbrEnabled === false ? 0n : config.invoiceCharge;
  const total = taxable + tax + invoiceCharge;
  amount(total, "total");
  return { subtotal, discount, taxable, basisPoints: fbrBasisPoints, praBasisPoints: effectivePraBasisPoints, fbrTaxable, praTaxable, fbrTax, praTax, tax, invoiceCharge, total };
}

export function calculateChange(total: bigint, received: bigint): bigint {
  amount(total, "total");
  amount(received, "received");
  if (received < total) throw new RangeError("Insufficient payment");
  return received - total;
}



