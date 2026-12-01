import { describe, expect, it } from "vitest";
import { annualSavings } from "../../src/features/subscriptions/pricing-cards";
import { pricingIntent } from "../../src/features/subscriptions/pricing-intent";

describe("published billing calculations", () => {
  it("calculates approved yearly savings in minor currency units", () => {
    expect(annualSavings(249900, 2499000)).toBe(499800);
    expect(annualSavings(599900, 5999000)).toBe(1199800);
  });
  it("never advertises savings when annual billing costs more", () => {
    expect(annualSavings(100, 1300)).toBe(0);
  });
  it("accepts only supported plan and interval selections", () => {
    expect(pricingIntent("professional", "yearly")).toEqual({ plan: "professional", interval: "yearly" });
    expect(pricingIntent("free", "monthly")).toBeNull();
    expect(pricingIntent("starter", "yearly&next=/admin")).toBeNull();
  });
});
