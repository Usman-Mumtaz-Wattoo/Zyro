import { beforeEach, describe, expect, it, vi } from "vitest";
import { planSchema, remainingTrialDays, trialDays } from "../../src/features/subscriptions/model";
const { authorize, rpc } = vi.hoisted(() => ({ authorize: vi.fn(), rpc: vi.fn() }));
vi.mock("@/features/platform/access", () => ({ requireOwner: authorize }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { configureTrial, savePlan, changeSubscription, enrollOrganization } from "../../src/features/subscriptions/actions";

beforeEach(() => { vi.resetAllMocks(); authorize.mockResolvedValue({ client: { rpc } }); rpc.mockResolvedValue({ error: null }); });
describe("subscription configuration", () => {
  it("keeps omitted commercial prices unset in a direct form request", async () => {
    const form = new FormData();
    form.set("name", "Approved plan"); form.set("description", ""); form.set("currency", "PKR");
    await savePlan(form);
    expect(rpc).toHaveBeenCalledWith("save_subscription_plan", expect.objectContaining({ p_monthly: null, p_yearly: null }));
  });
  it.each([100, null])("supports positive or unset prices %s", price => {
    expect(planSchema.parse({ name: "Approved plan", description: "", monthly: price, yearly: price, currency: "PKR" }).monthly).toBe(price);
  });
  it.each([-1, 0, 1.5, Infinity])("rejects invalid prices %s", price => {
    expect(planSchema.safeParse({ name: "Plan", description: "", monthly: price, yearly: null, currency: "PKR" }).success).toBe(false);
  });
  it("rejects Free plans while preserving unset draft prices", () => {
    const base = { name: "Free", description: "", planType: "FREE", currency: "PKR" };
    expect(planSchema.safeParse({ ...base, monthly: null, yearly: null }).success).toBe(false);
    expect(planSchema.safeParse({ ...base, monthly: 0, yearly: 1 }).success).toBe(false);
    expect(planSchema.safeParse({ ...base, monthly: 0, yearly: 0 }).success).toBe(false);
    expect(planSchema.parse({ ...base, planType: "PAID", monthly: null, yearly: null }).planType).toBe("PAID");
  });
  it("rejects Free submission before invoking the database", async () => {
    const form = new FormData(); form.set("name", "Free"); form.set("description", ""); form.set("planType", "FREE"); form.set("monthly", "0"); form.set("yearly", "0"); form.set("currency", "PKR");
    await expect(savePlan(form)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each([1, 14, 365])("accepts configured trial length %s", days => expect(trialDays.parse(days)).toBe(days));
  it.each([0, -1, 366, 1.5])("rejects trial length %s", days => expect(trialDays.safeParse(days).success).toBe(false));
  it("clamps expired trial display and counts partial remaining days", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(remainingTrialDays("2025-12-31T00:00:00Z", now)).toBe(0);
    expect(remainingTrialDays("2026-01-01T01:00:00Z", now)).toBe(1);
  });
  it.each([savePlan, configureTrial, changeSubscription, enrollOrganization])("authorizes each administrative operation before using input", async action => {
    authorize.mockRejectedValue(new Error("Forbidden"));
    await expect(action(new FormData())).rejects.toThrow("Forbidden");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("passes configured duration to the guarded database operation", async () => {
    const form = new FormData(); form.set("days", "21"); form.set("enabled", "on"); form.set("plan", "plan-id");
    await configureTrial(form);
    expect(rpc).toHaveBeenCalledWith("configure_trial", { p_days: 21, p_plan: "plan-id", p_enabled: true });
  });
  it("surfaces rejected lifecycle transitions", async () => {
    rpc.mockResolvedValue({ error: { code: "42501" } });
    const form = new FormData(); form.set("organization", "another-tenant"); form.set("status", "ACTIVE");
    await expect(changeSubscription(form)).rejects.toThrow("rejected");
  });
});
