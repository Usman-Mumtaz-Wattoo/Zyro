import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireOwner, rpc, revalidatePath } = vi.hoisted(() => ({ requireOwner: vi.fn(), rpc: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/platform/access", () => ({ requireOwner }));
vi.mock("../../src/features/platform/access", () => ({ requireOwner }));
vi.mock("next/cache", () => ({ revalidatePath }));
import { paymentReportRequest, readPaymentReports } from "../../src/features/platform/payment-reports";
import { recordPaymentReport, retractPaymentReport } from "../../src/features/platform/payment-actions";

const organization = "aabbccdd-1234-4567-890a-123456789abc";
const initial = { error: null, success: false };
function form() {
  const values = new FormData();
  values.set("organization", organization);
  values.set("method", "BANK_TRANSFER");
  values.set("reference", "BANK-2026-001");
  values.set("amount", "2500.45");
  return values;
}
beforeEach(() => {
  vi.resetAllMocks();
  requireOwner.mockResolvedValue({ client: { rpc } });
  rpc.mockResolvedValue({ data: { total: 0, reports: [] }, error: null });
});

describe("ZYRO subscription payment reports", () => {
  it("requires verified owner authorization before reading or writing", async () => {
    requireOwner.mockRejectedValue(new Error("MFA required"));
    await expect(readPaymentReports()).rejects.toThrow("MFA required");
    await expect(recordPaymentReport(initial, form())).rejects.toThrow("MFA required");
    await expect(retractPaymentReport(initial, new FormData())).rejects.toThrow("MFA required");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("reads only the fixed platform RPC with bounded search and pagination", async () => {
    const request = paymentReportRequest("  Example  ", "2");
    await readPaymentReports(request.query, request.currentPage);
    expect(rpc).toHaveBeenCalledWith("platform_payment_reports", { p_search: "Example", p_limit: 20, p_offset: 20 });
    expect(paymentReportRequest("a".repeat(110), "999").query).toHaveLength(100);
    expect(paymentReportRequest("", "501").currentPage).toBe(501);
    expect(paymentReportRequest("", "502").currentPage).toBe(1);
  });
  it("distinguishes no reports from missing migration and server failures", async () => {
    expect(await readPaymentReports()).toEqual({ total: 0, reports: [], error: null });
    rpc.mockResolvedValueOnce({ error: { code: "PGRST202", message: "private data" } });
    expect((await readPaymentReports()).error).toContain("migration");
    rpc.mockResolvedValueOnce({ error: { code: "42501", message: "secret" } });
    expect((await readPaymentReports()).error).toBe("Payment reports could not be loaded. Please try again later.");
  });
  it("rejects malformed read results without inventing payments", async () => {
    rpc.mockResolvedValue({ data: { total: "3", reports: [] } });
    expect((await readPaymentReports()).error).toContain("unexpected response");
  });
  it("parses exact PKR minor units and records an unverified report without subscription transitions", async () => {
    rpc.mockResolvedValue({ data: "report-id", error: null });
    expect(await recordPaymentReport(initial, form())).toEqual({ error: null, success: true });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("record_platform_payment_report", {
      p_organization: organization, p_method: "BANK_TRANSFER",
      p_reference: "BANK-2026-001", p_amount_minor: "250045",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/platform-admin/payments");
  });
  it("rejects zero, malformed, and negative amounts before RPC calls", async () => {
    for (const value of ["0", "0.00", "-2", "1.234", "abc"]) {
      const request = form(); request.set("amount", value);
      expect((await recordPaymentReport(initial, request)).success).toBe(false);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects invalid business IDs, methods, and references before RPC calls", async () => {
    for (const [field, value] of [["organization", "other-tenant"], ["method", "CARD"], ["reference", "x"]]) {
      const request = form(); request.set(field, value);
      expect((await recordPaymentReport(initial, request)).success).toBe(false);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it("surfaces duplicate references without claiming a payment was verified", async () => {
    rpc.mockResolvedValue({ error: { code: "23505", message: "sensitive bank data" } });
    const state = await recordPaymentReport(initial, form());
    expect(state.success).toBe(false);
    expect(state.error).toContain("already been recorded");
    expect(state.error).not.toContain("sensitive");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("requires an explicit reason and confirmation for audit-preserving retraction", async () => {
    const request = new FormData(); request.set("id", organization); request.set("reason", "Entered against wrong business");
    expect((await retractPaymentReport(initial, request)).success).toBe(false);
    request.set("confirm", "on");
    rpc.mockResolvedValue({ error: null });
    expect(await retractPaymentReport(initial, request)).toEqual({ error: null, success: true });
    expect(rpc).toHaveBeenCalledWith("retract_platform_payment_report", {
      p_report: organization, p_reason: "Entered against wrong business",
    });
    expect(rpc).not.toHaveBeenCalledWith("transition_subscription", expect.anything());
  });
});
