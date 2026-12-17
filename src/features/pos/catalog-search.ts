type ProductCodes = { sku: string; barcode: string | null };

type SearchableProduct = ProductCodes & { name: string; variant_label: string | null; category_id: string | null };
const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function catalogSearchTerm(value: string) {
  return value.trim().toLowerCase();
}

export function isNumericCatalogTerm(term: string) {
  return /^\d+$/.test(term);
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
  product: SearchableProduct,
  term: string,
  category: string,
) {
  const inCategory = !category || product.category_id === category;
  if (!term) return inCategory ? 0 : -1;
  const barcode = catalogSearchTerm(product.barcode ?? "");
  const sku = catalogSearchTerm(product.sku);
  if (barcode === term) return 10;
  if (sku === term) return 9;
  if (barcode && barcode === alternateBarcode(term)) return 8;

  if (isNumericCatalogTerm(term)) {
    if (sku.split(/\D+/).includes(term)) return 7;
    if (barcode.startsWith(term)) return 5;
    return sku.includes(term) ? 2 : -1;
  }

  const name = catalogSearchTerm(product.name);
  if (inCategory && name === term) return 7;
  if (inCategory && name.startsWith(term)) return 6;
  if (barcode.startsWith(term) || sku.startsWith(term)) return 5;
  if (inCategory) {
    const wordBoundaryMatches = [...name.matchAll(/[^\p{L}\p{N}]+/gu)];
    if (wordBoundaryMatches.some(match => name.startsWith(term, match.index + match[0].length))) return 4;
    if (name.includes(term)) return 3;
  }
  if (barcode.includes(term) || sku.includes(term)) return 2;
  return inCategory && (catalogSearchTerm(product.variant_label ?? "").includes(term)
    || product.category_id === term) ? 1 : -1;
}

export function rankCatalogProducts<T extends SearchableProduct>(products: readonly T[], term: string, category: string) {
  const matches = products.map(product => ({ product, rank: catalogSearchRank(product, term, category) }));
  const minimumRank = isNumericCatalogTerm(term) && matches.some(match => match.rank >= 7) ? 7 : 0;
  return matches.filter(result => result.rank >= minimumRank)
    .sort((left, right) => right.rank - left.rank
      || (term ? left.product.name.length - right.product.name.length : 0)
      || nameOrder.compare(left.product.name, right.product.name)
      || nameOrder.compare(left.product.sku, right.product.sku))
    .map(result => result.product);
}
