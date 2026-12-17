import { describe, expect, it } from "vitest";
import { catalogSearchRank, catalogSearchTerm, exactCatalogProduct } from "../../src/features/pos/catalog-search";

const coffee = { name: "Arabica", sku: "COFFEE-250", barcode: "012345678905", category_id: "coffee", variant_label: null };
const shirt = { name: "Polo shirt", sku: "SHIRT_S", barcode: null, category_id: "apparel", variant_label: "Small" };

describe("POS catalog search", () => {
  it("finds partial SKUs and barcodes even with a different category selected", () => {
    expect(catalogSearchRank(coffee, catalogSearchTerm(" ffee-2 "), "apparel")).toBe(1);
    expect(catalogSearchRank(coffee, "012345", "apparel")).toBe(1);
    expect(catalogSearchRank(coffee, "arabica", "apparel")).toBe(-1);
    expect(catalogSearchRank(shirt, "small", "apparel")).toBe(0);
  });

  it("prefers a barcode over a different product's matching SKU", () => {
    expect(exactCatalogProduct([{ ...shirt, sku: coffee.barcode }, coffee], coffee.barcode)).toBe(coffee);
  });

  it("matches equivalent UPC-A and EAN-13 values without stripping other zeros or punctuation", () => {
    expect(exactCatalogProduct([coffee], "0012345678905")).toBe(coffee);
    expect(exactCatalogProduct([coffee], "12345678905")).toBeUndefined();
    expect(exactCatalogProduct([shirt], "shirt_s")).toBe(shirt);
    expect(exactCatalogProduct([shirt], "shirts")).toBeUndefined();
  });
});
