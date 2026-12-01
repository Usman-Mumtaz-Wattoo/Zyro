import { describe, expect, it } from "vitest";
import { getPageRange, getPageWindow, PAGE_SIZE } from "../../src/lib/page-window";

describe("inclusive database pagination", () => {
  it("requests one extra row as a next-page sentinel", () => {
    expect(getPageRange(1)).toEqual([0, PAGE_SIZE]);
    expect(getPageRange(2)).toEqual([PAGE_SIZE, PAGE_SIZE * 2]);
  });

  it("renders at most 25 rows and reports the sentinel separately", () => {
    expect(getPageWindow([])).toEqual({ items: [], hasNextPage: false });
    const page = getPageWindow(Array.from({ length: PAGE_SIZE + 1 }, (_, i) => i));
    expect(page.items).toHaveLength(PAGE_SIZE);
    expect(page.items.at(-1)).toBe(PAGE_SIZE - 1);
    expect(page.hasNextPage).toBe(true);
  });

  it("does not show a next link when there are exactly 25 results", () => {
    expect(getPageWindow(Array.from({ length: PAGE_SIZE }, (_, i) => i)).hasNextPage).toBe(false);
  });
});
