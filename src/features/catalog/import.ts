"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseCsv } from "@/lib/csv-parse";
import { parseRupeesToMinor } from "@/lib/money/parse";

export type ImportRowResult = { line: number; sku: string; status: "created" | "skipped"; reason?: string };
export type ImportState = { error?: string; created?: number; skipped?: number; rows?: ImportRowResult[] };

const MAX_ROWS = 500, MAX_BYTES = 512 * 1024;
const REQUIRED = ["name", "sku", "price"] as const;
const TAX = new Set(["goods", "service", "exempt"]);

/** Imports products one by one through create_product_with_stock. A row that fails is skipped and reported; re-running the same file never creates duplicates because SKUs are unique. */
export async function importProducts(_state: ImportState, form: FormData): Promise<ImportState> {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const file = form.get("file"), branch = z.uuid().safeParse(form.get("branchId"));
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > MAX_BYTES) return { error: "The file is larger than 512 KB. Split it into smaller files." };
  if (!branch.success) return { error: "Choose the branch that receives opening stock." };
  const table = parseCsv(await file.text());
  if (table.length < 2) return { error: "The file needs a header row and at least one product." };
  const header = table[0].map(h => h.trim().toLowerCase());
  const missing = REQUIRED.filter(c => !header.includes(c));
  if (missing.length) return { error: `Missing column(s): ${missing.join(", ")}. Required: name, sku, price. Optional: barcode, cost, tax_class, opening_qty.` };
  if (table.length - 1 > MAX_ROWS) return { error: `Import at most ${MAX_ROWS} products at a time.` };
  const col = (row: string[], name: string) => (row[header.indexOf(name)] ?? "").trim();
  const rows: ImportRowResult[] = [];
  const seen = new Set<string>();
  let created = 0;
  for (let i = 1; i < table.length; i++) {
    const row = table[i], line = i + 1, sku = col(row, "sku");
    const skip = (reason: string) => rows.push({ line, sku, status: "skipped", reason });
    const name = col(row, "name"), price = parseRupeesToMinor(col(row, "price")), cost = col(row, "cost") === "" ? 0n : parseRupeesToMinor(col(row, "cost"));
    const taxClass = (col(row, "tax_class") || "goods").toLowerCase(), qtyRaw = col(row, "opening_qty") || "0";
    if (name.length < 1 || name.length > 160) { skip("Name must be 1-160 characters."); continue; }
    if (sku.length < 1 || sku.length > 80) { skip("SKU must be 1-80 characters."); continue; }
    if (seen.has(sku.toLowerCase())) { skip("SKU appears earlier in this file."); continue; }
    seen.add(sku.toLowerCase());
    if (price === null) { skip("Price must look like 250 or 250.50."); continue; }
    if (cost === null) { skip("Cost must look like 120 or 120.50."); continue; }
    if (!TAX.has(taxClass)) { skip("tax_class must be goods, service or exempt."); continue; }
    if (!/^\d{1,9}$/.test(qtyRaw)) { skip("opening_qty must be a whole number."); continue; }
    const { error } = await client.rpc("create_product_with_stock", {
      p_organization_id: organizationId, p_name: name, p_sku: sku, p_barcode: col(row, "barcode") || null, p_category_id: null, p_tax_classification: taxClass,
      p_price_minor: price.toString(), p_cost_minor: cost.toString(), p_branch_id: branch.data, p_opening_quantity: qtyRaw, p_stock_reason: "Opening stock (import)",
    });
    if (error) { skip(error.code === "23505" ? "SKU or barcode already exists." : error.message.includes("Subscription limit") ? "Your plan's product limit has been reached." : error.code === "42501" ? "Not permitted." : "Could not create this product."); if (error.message.includes("Subscription limit")) break; continue; }
    created++; rows.push({ line, sku, status: "created" });
  }
  revalidatePath("/workspace/catalog");
  return { created, skipped: rows.length - created, rows };
}
