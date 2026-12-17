type ProductCodes = { sku: string; barcode: string | null };

export function catalogSearchTerm(value: string) {
  return value.trim().toLowerCase();
}

// Some readers return a UPC-A as an EAN-13 with a leading zero.
export function alternateBarcode(value: string) {
  if (/^\d{12}$/.test(value)) return "0" + value;
  if (/^0\d{12}$/.test(value)) return value.slice(1);
  return null;
}

export function exactCatalogProduct<T extends ProductCodes>(products: readonly T[], term: string) {
  const alternate = alternateBarcode(term);
  return products.find(product => catalogSearchTerm(product.barcode ?? "") === term)
    ?? products.find(product => catalogSearchTerm(product.sku) === term)
    ?? (alternate ? products.find(product => catalogSearchTerm(product.barcode ?? "") === alternate) : undefined);
}

export function catalogSearchRank(
  product: ProductCodes & { name: string; variant_label: string | null; category_id: string | null },
  term: string,
  category: string,
) {
  const inCategory = !category || product.category_id === category;
  if (!term) return inCategory ? 0 : -1;
  const barcode = catalogSearchTerm(product.barcode ?? "");
  const sku = catalogSearchTerm(product.sku);
  if (barcode === term) return 4;
  if (sku === term) return 3;
  if (barcode && barcode === alternateBarcode(term)) return 2;
  if (barcode.includes(term) || sku.includes(term)) return 1;
  return inCategory && (catalogSearchTerm(product.name).includes(term)
    || catalogSearchTerm(product.variant_label ?? "").includes(term)
    || product.category_id === term) ? 0 : -1;
}
