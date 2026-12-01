import { beforeEach, describe, expect, it, vi } from "vitest";

const { workspace, rpc, cookieDelete } = vi.hoisted(() => ({ workspace: vi.fn(), rpc: vi.fn(), cookieDelete: vi.fn() }));
vi.mock("@/lib/permissions/workspace", () => ({ requireWorkspace: workspace }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: cookieDelete }) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`Redirect ${path}`); } }));
import { cancelSubscription, requestCheckout } from "../../src/features/subscriptions/checkout-actions";

const plan = "bba5a0cd-fcd0-4bb6-84b8-217d79953b76";
beforeEach(() => {
  vi.resetAllMocks();
  workspace.mockResolvedValue({ role: "OWNER", organizationId: "org-from-session", client: { rpc } });
  rpc.mockResolvedValue({ data: "invoice-id", error: null });
});

describe("business owner checkout request", () => {
  const form = () => { const f = new FormData(); f.set("plan",plan); f.set("interval","MONTHLY"); return f; };
  it("derives the business from authenticated membership, ignoring a forged form field", async () => {
    const f = form(); f.set("organization","another-business");
    await expect(requestCheckout(f)).rejects.toThrow("Redirect /workspace/settings/subscription");
    expect(rpc).toHaveBeenCalledWith("request_subscription_checkout", { p_org: "org-from-session", p_plan: plan, p_interval: "MONTHLY" });
  });
  it("does not call the RPC for cashiers", async () => {
    workspace.mockResolvedValue({ role: "CASHIER", organizationId: "org-from-session", client: { rpc } });
    await expect(requestCheckout(form())).rejects.toThrow("Only business owners");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects invalid plan selections before the database", async () => {
    const f = form(); f.set("interval","FREE");
    await expect(requestCheckout(f)).rejects.toThrow("valid plan");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("does not clear selection or imply success when invoice creation fails", async () => {
    rpc.mockResolvedValue({ error: { code: "42501" } });
    vi.spyOn(console,"error").mockImplementation(() => {});
    await expect(requestCheckout(form())).rejects.toThrow("invoice could not be requested");
    expect(cookieDelete).not.toHaveBeenCalled();
  });
  it("requires explicit cancellation confirmation and authenticated owner", async () => {
    await expect(cancelSubscription(new FormData())).rejects.toThrow("Confirm immediate cancellation");
    expect(rpc).not.toHaveBeenCalled();
    const f = new FormData(); f.set("confirm", "on");
    await expect(cancelSubscription(f)).rejects.toThrow("Redirect /workspace/settings/subscription");
    expect(rpc).toHaveBeenCalledWith("tenant_cancel_subscription", { p_org: "org-from-session" });
  });
});
