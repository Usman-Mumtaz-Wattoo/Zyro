import { beforeEach, describe, expect, it, vi } from "vitest";
import { billingPage, billingPrice, capacity, deadlinePassed, subscriptionGuidance, type BillingSubscription } from "../../src/features/subscriptions/billing-model";
const { workspace, owner, from, rpc } = vi.hoisted(() => ({ workspace: vi.fn(), owner: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/permissions/workspace", () => ({ requireWorkspace: workspace }));
vi.mock("@/features/platform/access", () => ({ requireOwner: owner }));
import { billingFailure, readBilling } from "../../src/features/subscriptions/billing-read";
import { savePlan, changeSubscription } from "../../src/features/subscriptions/actions";

type Result = { data?: unknown; error?: { message?: string; code?: string; details?: string; hint?: string }; count?: number | null };
let results: Record<string, Result>;
let filters: Array<[string, string, unknown]>;
beforeEach(() => {
  vi.resetAllMocks();
  filters = [];
  results = { organization_subscriptions: { data: null }, subscription_plans: { data: [] }, subscription_events: { data: [] }, branches: { count: 2 }, organization_memberships: { count: 5 }, products: { count: 19 } };
  rpc.mockResolvedValue({ data: [], error: null });
  from.mockImplementation((table: string) => {
    const builder = {
      select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
      eq(column: string, value: unknown) { filters.push([table, column, value]); return builder; },
      then(resolve: (value: Result) => unknown) { return Promise.resolve(results[table]).then(resolve); },
    };
    return builder;
  });
  workspace.mockResolvedValue({ client: { from, rpc }, role: "OWNER", organizationId: "tenant-a" });
  owner.mockRejectedValue(new Error("Platform access denied"));
});
describe("owner billing data boundary", () => {
  it("loads exact active usage and scopes every tenant query to session membership", async () => {
    const data = await readBilling();
    expect(data.usage).toEqual({ branches: 2, staff: 5, products: 19 });
    for (const table of ["organization_subscriptions", "subscription_events", "branches", "organization_memberships", "products"]) expect(filters).toContainEqual([table, "organization_id", "tenant-a"]);
    for (const table of ["branches", "organization_memberships", "products"]) expect(filters).toContainEqual([table, "active", true]);
  });
  it.each(["CASHIER", "MANAGER", "ACCOUNTANT", "INVENTORY_MANAGER"])("denies %s before any billing query", async role => {
    workspace.mockResolvedValue({ client: { from }, role, organizationId: "tenant-a" });
    await expect(readBilling()).rejects.toThrow("404");
    expect(from).not.toHaveBeenCalled();
  });
  it("propagates signed-out denial", async () => {
    workspace.mockRejectedValue(new Error("Login required"));
    await expect(readBilling()).rejects.toThrow("Login required");
    expect(from).not.toHaveBeenCalled();
  });
  it.each(["organization_subscriptions", "subscription_events"])("rejects cross-tenant data in %s", async table => {
    const row = { organization_id: "tenant-b" };
    results[table] = { data: table === "subscription_events" ? [row] : row };
    await expect(readBilling()).rejects.toThrow("ownership");
  });
  it("distinguishes absent subscription and empty history from unavailable configuration", async () => {
    const empty = await readBilling();
    expect(empty.subscription).toBeNull(); expect(empty.events).toEqual([]); expect(empty.subscriptionError).toBe(false);
    results.organization_subscriptions = { error: { message: "relation missing" } };
    results.subscription_events = { error: { message: "relation missing" } };
    results.branches = { error: { message: "query failed" } };
    const failure = await readBilling();
    expect(failure.subscriptionError).toBe(true); expect(failure.eventsError).toBe(true); expect(failure.usage.branches).toBeNull();
  });
  it("classifies missing schema, schema mismatch and authorization separately from empty records", async () => {
    expect(billingFailure(null)).toBeNull();
    expect(billingFailure({ code: "PGRST205" })).toContain("migration");
    expect(billingFailure({ code: "42P01" })).toContain("migration");
    expect(billingFailure({ code: "PGRST200" })).toContain("schema");
    expect(billingFailure({ code: "42501" })).toContain("not authorized");
    results.organization_subscriptions = { error: { code: "PGRST205", message: "missing" } };
    results.subscription_plans = { error: { code: "42501", message: "denied" } };
    results.subscription_events = { data: [] };
    const data = await readBilling();
    expect(data.subscriptionFailure).toContain("migration");
    expect(data.plansFailure).toContain("not authorized");
    expect(data.eventsFailure).toBeNull();
  });
  it("logs one readable diagnostic per failed section and redacts sensitive error values", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      results.organization_subscriptions = { error: {
        code: "PGRST205", message: "Could not find table 'public.organization_subscriptions' in schema cache",
        details: "Key (email)=(customer@example.com) password=topsecret https://private.example.com/path",
        hint: "Try token=secret123 for 09fb8af9-02df-45bb-be14-ce0078075cc4",
      } };
      results.subscription_plans = { error: {} };
      await readBilling();
      expect(log).toHaveBeenCalledTimes(2);
      const [line] = log.mock.calls[0];
      expect(typeof line).toBe("string");
      expect(line).toContain("section=organization_subscriptions code=PGRST205 message=Could not find table");
      expect(line).toContain("details=");
      expect(line).toContain("hint=");
      expect(line).not.toMatch(/customer@example|topsecret|private\.example|secret123|09fb8af9/);
      expect(log.mock.calls[1][0]).toContain("section=subscription_plans/plan_features code=unavailable message=unavailable details=unavailable hint=unavailable");
    } finally { log.mockRestore(); }
  });
  it("loads only active plans and additionally removes unpublished returned rows", async () => {
    results.subscription_plans = { data: [{ id: "visible", active: true, visibility: "PUBLIC", archived_at: null, plan_type: "PAID", monthly_price_minor: 100, yearly_price_minor: 1000 }, { id: "hidden", active: true, visibility: "HIDDEN", archived_at: null, plan_type: "PAID", monthly_price_minor: 100, yearly_price_minor: 1000 }] };
    expect((await readBilling()).plans.map(plan => plan.id)).toEqual(["visible"]);
    expect(filters).toContainEqual(["subscription_plans", "active", true]);
  });
  it("loads the actual subscription and preserves event timestamps", async () => {
    const subscription = { organization_id: "tenant-a", status: "TRIALING", trial_end: "2026-12-01T00:00:00Z" };
    const event = { id: 1, organization_id: "tenant-a", event: "TRIAL_STARTED", created_at: "2026-11-17T00:00:00Z" };
    results.organization_subscriptions = { data: subscription }; results.subscription_events = { data: [event] };
    const data = await readBilling(); expect(data.subscription).toEqual(subscription); expect(data.events).toEqual([event]);
  });
  it("loads a tenant-owned Free subscription with genuine usage and event history", async () => {
    results.organization_subscriptions = { data: { organization_id: "tenant-a", billing_interval: "FREE", subscription_plans: { plan_type: "FREE" } } };
    results.subscription_events = { data: [{ id: 1, organization_id: "tenant-a", event: "FREE_STARTED" }] };
    const billing = await readBilling();
    expect(billing.subscription?.billing_interval).toBe("FREE");
    expect(billing.events[0].event).toBe("FREE_STARTED");
    expect(billing.usage.branches).toBe(2);
  });
  it("rejects a Free record assigned to a paid plan", async () => {
    results.organization_subscriptions = { data: { organization_id: "tenant-a", billing_interval: "FREE", subscription_plans: { plan_type: "PAID" } } };
    await expect(readBilling()).rejects.toThrow("inconsistent");
  });
  it.each([savePlan, changeSubscription])("denies tenant attempts at plan editing or paid activation", async action => {
    const form = new FormData(); form.set("status", "ACTIVE"); form.set("organization", "tenant-b"); form.set("monthly", "0");
    await expect(action(form)).rejects.toThrow("Platform access denied");
  });
});
describe("billing presentation", () => {
  it("preserves unset prices and formats recorded minor units", () => {
    expect(billingPrice(null, "PKR")).toBe("Price not published");
    expect(billingPrice(12345, "PKR")).toContain("123.45");
    expect(billingPrice(0, "PKR")).toContain("0.00");
  });
  it("calculates remaining, exceeded, zero and unlimited capacity", () => {
    const feature = { feature: "branches", enabled: true, limit_value: 5 };
    expect(capacity(2, feature)).toEqual({ label: "3 remaining of 5", percent: 40 });
    expect(capacity(7, feature).label).toBe("2 above the limit of 5");
    expect(capacity(0, { ...feature, limit_value: 0 }).percent).toBe(100);
    expect(capacity(20, { ...feature, limit_value: null }).label).toBe("Unlimited");
    expect(capacity(null, feature).label).toBe("Usage unavailable");
    expect(capacity(2, { ...feature, enabled: false }).label).toBe("Not included in your plan");
  });
  it("explains elapsed trial deadlines without replacing stored status", () => {
    const subscription = { status: "TRIALING", trial_end: "2026-01-01T00:00:00Z" } as BillingSubscription;
    expect(deadlinePassed(subscription, Date.parse("2026-01-02"))).toBe(true);
    expect(subscription.status).toBe("TRIALING");
  });
  it("shows Free as permanent without suggesting a trial or renewal", () => {
    const free = { status: "ACTIVE", billing_interval: "FREE", trial_end: null, period_end: null } as BillingSubscription;
    expect(deadlinePassed(free, Date.parse("2099-01-01"))).toBe(false);
    expect(subscriptionGuidance(free)).toBe("Free plan — no scheduled expiry or renewal");
    expect(subscriptionGuidance({ ...free, status: "SUSPENDED" })).toContain("suspended");
    expect(subscriptionGuidance({ ...free, status: "CANCELLED" })).toContain("immediate");
  });
  it("retains paid monthly and yearly expiry display", () => {
    for (const billing_interval of ["MONTHLY", "YEARLY"] as const) {
      const paid = { status: "ACTIVE", billing_interval, period_end: "2026-01-01T00:00:00Z" } as BillingSubscription;
      expect(deadlinePassed(paid, Date.parse("2026-01-02"))).toBe(true);
    }
  });
  it("accepts only bounded numeric pagination", () => {
    expect(billingPage("2")).toBe(2); expect(billingPage("-1")).toBe(1); expect(billingPage("999999999")).toBe(1); expect(billingPage(["2"])).toBe(1);
  });
});
