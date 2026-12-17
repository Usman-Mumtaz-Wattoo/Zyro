import { describe, expect, it } from "vitest";
import { catalogSearchRank, catalogSearchTerm, exactCatalogProduct, rankCatalogProducts } from "../../src/features/pos/catalog-search";

const coffee = { name: "Arabica", sku: "COFFEE-250", barcode: "012345678905", category_id: "coffee", variant_label: null };
const shirt = { name: "Polo shirt", sku: "SHIRT_S", barcode: null, category_id: "apparel", variant_label: "Small" };

describe("POS catalog search", () => {
  it("finds partial SKUs and barcodes even with a different category selected", () => {
    expect(catalogSearchRank(coffee, catalogSearchTerm(" ffee-2 "), "apparel")).toBeGreaterThan(0);
    expect(catalogSearchRank(coffee, "012345", "apparel")).toBeGreaterThan(0);
    expect(catalogSearchRank(coffee, "arabica", "apparel")).toBe(-1);
    expect(catalogSearchRank(shirt, "small", "apparel")).toBeGreaterThan(0);
  });

  it("orders exact, prefix, word-start and substring matches by name", () => {
    const products = ["Steak Seasoning", "Green Tea", "Tea Bags", "Tea", "Tea Box"].map((name, index) => ({
      ...coffee, name, sku: "ITEM-" + index, barcode: null,
    }));
    expect(rankCatalogProducts(products, "tea", "").map(product => product.name)).toEqual([
      "Tea", "Tea Box", "Tea Bags", "Green Tea", "Steak Seasoning",
    ]);
  });

  it("keeps exact codes above name matches", () => {
    const nameMatch = { ...shirt, name: "COFFEE-250" };
    expect(rankCatalogProducts([nameMatch, coffee], "coffee-250", "")).toEqual([coffee, nameMatch]);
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
