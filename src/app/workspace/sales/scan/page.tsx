import { requireWorkspace } from "@/lib/permissions/workspace";
import { InvoiceScanner } from "@/features/sales/scanner";
export default async function ScanPage() {
  await requireWorkspace("sales.read");
  return <main className="workspace"><h1>Scan an invoice</h1><InvoiceScanner /></main>;
}
