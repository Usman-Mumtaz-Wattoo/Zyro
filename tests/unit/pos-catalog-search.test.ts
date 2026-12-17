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

  it("shows SKU 004 without unrelated barcodes containing those digits", () => {
    const chickpeas = { ...coffee, name: "Chickpeas 500 g", sku: "DEMO-UB-004", barcode: "8964004123456" };
    const foil = { ...coffee, name: "Aluminium Foil 10 m", sku: "DEMO-UB-047", barcode: "8964004654321" };
    const prefix = { ...coffee, name: "Bottled Water", sku: "DEMO-UB-048", barcode: "0046175235597" };
    const otherSku = { ...coffee, name: "Flour", sku: "DEMO-UB-1004", barcode: null };
    const numberInName = { ...coffee, name: "Mix 004", sku: "MIX", barcode: null };
    expect(rankCatalogProducts([foil, prefix, otherSku, numberInName, chickpeas], "004", "")).toEqual([chickpeas]);
    expect(rankCatalogProducts([foil, prefix, otherSku], "004", "")).toEqual([prefix, otherSku]);
    expect(rankCatalogProducts([foil, prefix], "0046175235597", "")).toEqual([prefix]);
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
