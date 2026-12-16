import { beforeEach, describe, expect, it, vi } from "vitest";

const { workspace, rpc, cookieDelete, tracker, passport, config, status } = vi.hoisted(() => ({
  workspace: vi.fn(), rpc: vi.fn(), cookieDelete: vi.fn(), tracker: vi.fn(), passport: vi.fn(), config: vi.fn(), status: vi.fn(),
}));
vi.mock("@/lib/permissions/workspace", () => ({ requireWorkspace: workspace }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: cookieDelete }) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`Redirect ${path}`); } }));
vi.mock("@/features/console/safepay", () => ({
  safepayConfig: config, safepayStatus: status, createTracker: tracker, createPassport: passport,
  checkoutUrl: (p: { tracker: string; redirectUrl: string }) => `https://sandbox.example/embedded/?tracker=${p.tracker}&return=${encodeURIComponent(p.redirectUrl)}`,
}));
import { cancelSubscription, changePlan, startCheckout, startTrial } from "../../src/features/subscriptions/checkout-actions";

const plan = "bba5a0cd-fcd0-4bb6-84b8-217d79953b76";
const form = (extra: Record<string, string> = {}) => { const f = new FormData(); f.set("plan", plan); f.set("interval", "MONTHLY"); for (const [k, v] of Object.entries(extra)) f.set(k, v); return f; };
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  workspace.mockResolvedValue({ role: "OWNER", organizationId: "org-from-session", client: { rpc } });
  config.mockReturnValue({ apiKey: "k", secretKey: "s" });
  status.mockReturnValue({ liveRequested: false, siteUrl: "https://zyro.example" });
  tracker.mockResolvedValue("track_12345678-abcd");
  passport.mockResolvedValue("tbt-token-value");
  rpc.mockImplementation(async (fn: string) => {
    if (fn === "request_subscription_checkout") return { data: "invoice-1", error: null };
    if (fn === "tenant_checkout_invoice") return { data: { number: "INV-1", currency: "PKR", outstanding_minor: "249900" }, error: null };
    return { data: "payment-1", error: null };
  });
});

describe("business owner Safepay checkout", () => {
  it("uses the session business and the database amount, ignoring forged fields, then redirects to Safepay", async () => {
    await expect(startCheckout({}, form({ organization: "another-business", amount: "1", p_org: "x" }))).rejects.toThrow(/Redirect https:\/\/sandbox\.example\/embedded\/\?tracker=track_12345678-abcd/);
    expect(rpc).toHaveBeenCalledWith("request_subscription_checkout", { p_org: "org-from-session", p_plan: plan, p_interval: "MONTHLY" });
    expect(tracker).toHaveBeenCalledWith(expect.anything(), 249900n, "PKR", "INV-1", "zyro-subscription", undefined);
    expect(rpc).toHaveBeenCalledWith("tenant_start_gateway_payment", { p_org: "org-from-session", p_invoice: "invoice-1", p_tracker: "track_12345678-abcd" });
    expect(cookieDelete).toHaveBeenCalled();
  });
  it("never starts checkout for non-owners", async () => {
    workspace.mockResolvedValue({ role: "CASHIER", organizationId: "org-from-session", client: { rpc } });
    expect((await startCheckout({}, form())).error).toMatch(/business owner/);
    expect(rpc).not.toHaveBeenCalled(); expect(tracker).not.toHaveBeenCalled();
  });
  it("rejects invalid selections before the database", async () => {
    expect((await startCheckout({}, form({ interval: "FREE" }))).error).toMatch(/valid plan/);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("refuses when the sandbox is not configured or live is requested", async () => {
    config.mockReturnValue(null);
    expect((await startCheckout({}, form())).error).toMatch(/not available/);
    status.mockReturnValue({ liveRequested: true, siteUrl: "https://zyro.example" }); config.mockReturnValue({});
    expect((await startCheckout({}, form())).error).toMatch(/not available/);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("does not clear the selection or contact Safepay when the invoice cannot be created", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "An invoice for a different plan is already open" } });
    expect((await startCheckout({}, form())).error).toMatch(/open invoice/);
    expect(tracker).not.toHaveBeenCalled(); expect(cookieDelete).not.toHaveBeenCalled();
  });
  it("returns a friendly error, not a redirect, when Safepay is unreachable", async () => {
    tracker.mockRejectedValue(new Error("down"));
    expect((await startCheckout({}, form())).error).toMatch(/Nothing was charged/);
    expect(cookieDelete).not.toHaveBeenCalled();
  });
  it("charges an upgrade from the invoice created by the database, and schedules downgrades without paying", async () => {
    rpc.mockImplementation(async (fn: string) => {
      if (fn === "tenant_change_plan") return { data: { result: "pay_now", invoice_id: "invoice-up" }, error: null };
      if (fn === "tenant_checkout_invoice") return { data: { number: "INV-UP", currency: "PKR", outstanding_minor: "123400" }, error: null };
      return { data: "payment-1", error: null };
    });
    await expect(changePlan({}, form({ amount: "1" }))).rejects.toThrow(/Redirect https:\/\/sandbox\.example/);
    expect(tracker).toHaveBeenCalledWith(expect.anything(), 123400n, "PKR", "INV-UP", "zyro-subscription", undefined);
    expect(rpc).toHaveBeenCalledWith("tenant_change_plan", { p_org: "org-from-session", p_plan: plan, p_interval: "MONTHLY" });
    tracker.mockClear();
    rpc.mockImplementation(async () => ({ data: { result: "scheduled" }, error: null }));
    await expect(changePlan({}, form())).rejects.toThrow("Redirect /workspace/billing?notice=scheduled");
    expect(tracker).not.toHaveBeenCalled();
  });
  it("routes eligible owners through card verification without starting the trial", async () => {
    rpc.mockResolvedValue({ data: { eligible: true }, error: null });
    await expect(startTrial()).rejects.toThrow("Redirect /trial-card");
    expect(rpc).toHaveBeenCalledWith("tenant_trial_eligibility", { p_org: "org-from-session" });
    expect(rpc).not.toHaveBeenCalledWith("tenant_start_trial", expect.anything());
    rpc.mockResolvedValue({ error: { code: "22023" } });
    await expect(startTrial()).rejects.toThrow("Redirect /workspace/billing?notice=trial-unavailable");
  });
  it("requires explicit cancellation confirmation and an authenticated owner", async () => {
    await expect(cancelSubscription(new FormData())).rejects.toThrow("Confirm immediate cancellation");
    const f = new FormData(); f.set("confirm", "on");
    await expect(cancelSubscription(f)).rejects.toThrow("Redirect /workspace/billing");
    expect(rpc).toHaveBeenCalledWith("tenant_cancel_subscription", { p_org: "org-from-session" });
  });
});
