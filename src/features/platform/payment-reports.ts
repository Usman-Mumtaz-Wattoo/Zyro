import "server-only";
import { requireOwner } from "./access";

export type PaymentReport = {
  id: string;
  organization_id: string;
  organization_name: string;
  plan_name: string;
  method: "BANK_TRANSFER" | "CASH" | "OTHER";
  external_reference: string;
  amount_minor: string;
  currency: "PKR";
  created_at: string;
  retracted_at: string | null;
  retraction_reason: string | null;
};

export function paymentReportRequest(search: string | undefined, page: string | undefined) {
  const query = typeof search === "string" ? search.trim().slice(0, 100) : "";
  const currentPage = typeof page === "string" && /^[1-9]\d{0,2}$/.test(page) && Number(page) <= 501 ? Number(page) : 1;
  return { query, currentPage };
}

export async function readPaymentReports(search = "", page = 1): Promise<{ reports: PaymentReport[]; total: number; error: string | null }> {
  const { client } = await requireOwner();
  const { data, error } = await client.rpc("platform_payment_reports", {
    p_search: search, p_limit: 20, p_offset: (page - 1) * 20,
  });
  if (error) return { reports: [], total: 0, error: ["PGRST202", "42883"].includes(error.code ?? "")
    ? "The payment report migration has not been deployed to this database."
    : "Payment reports could not be loaded. Please try again later." };
  if (!data || !Array.isArray(data.reports) || !Number.isSafeInteger(data.total) || data.total < 0) {
    return { reports: [], total: 0, error: "The payment register returned an unexpected response." };
  }
  return { reports: data.reports as PaymentReport[], total: data.total, error: null };
}
