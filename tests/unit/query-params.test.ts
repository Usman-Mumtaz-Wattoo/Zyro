import { expect, test } from "vitest";
import { singleValueParams } from "@/lib/query-params";

test("workspace filters accept repeated parameters without passing arrays to string operations", () => {
  const filters = singleValueParams({ q: ["Coffee", "Tea"], page: "2", from: ["2026-12-08"], branch: undefined });
  expect(filters).toEqual({ q: "Coffee", page: "2", from: "2026-12-08", branch: undefined });
  expect(filters.q?.trim()).toBe("Coffee");
});
