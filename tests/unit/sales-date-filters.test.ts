import { describe, expect, it } from "vitest";
import { pakistanDayAfterStart, pakistanDayStart, parseSaleDateRange } from "../../src/features/sales/date-filters";

describe("sales date filters", () => {
  it("accepts real leap dates and rejects impossible dates", () => {
    expect(parseSaleDateRange("2024-02-29", "2024-03-01")).toMatchObject({
      from: "2024-02-29", to: "2024-03-01", invalidDate: false, invalidOrder: false,
    });
    expect(parseSaleDateRange("2025-02-29", "").invalidDate).toBe(true);
    expect(parseSaleDateRange("2025-13-01", "").invalidDate).toBe(true);
  });

  it("detects a reversed date range", () => {
    expect(parseSaleDateRange("2026-11-19", "2026-11-18").invalidOrder).toBe(true);
  });

  it("uses Pakistan midnight boundaries without relying on the server timezone", () => {
    expect(pakistanDayStart("2026-11-18")).toBe("2026-11-17T19:00:00.000Z");
    expect(pakistanDayAfterStart("2026-11-18")).toBe("2026-11-18T19:00:00.000Z");
    expect(() => pakistanDayStart("2026-02-30")).toThrow(RangeError);
  });
});
