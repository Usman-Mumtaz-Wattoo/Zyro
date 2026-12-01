import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireOwner, rpc } = vi.hoisted(() => ({ requireOwner: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/platform/access", () => ({ requireOwner }));
vi.mock("../../src/features/platform/access", () => ({ requireOwner }));
import { activityRequest, readPlatformActivity } from "../../src/features/platform/activity";

beforeEach(() => {
  vi.resetAllMocks();
  requireOwner.mockResolvedValue({ client: { rpc } });
  rpc.mockResolvedValue({ data: { total: 0, activities: [] }, error: null });
});

describe("platform activity", () => {
  it("requires a verified owner before accessing any audit events", async () => {
    requireOwner.mockRejectedValue(new Error("AAL2 required"));
    await expect(readPlatformActivity()).rejects.toThrow("AAL2 required");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("uses a bounded server RPC for searched pages", async () => {
    const request = activityRequest(" plan.updated ", "2");
    await readPlatformActivity(request.search, request.page);
    expect(rpc).toHaveBeenCalledWith("platform_activity", {
      p_search: "plan.updated", p_limit: 25, p_offset: 25,
    });
    expect(activityRequest("x".repeat(160), "999").search).toHaveLength(100);
    expect(activityRequest("", "999").page).toBe(1);
  });
  it("returns a real empty state and safe errors without leaking SQL messages", async () => {
    expect(await readPlatformActivity()).toEqual({ activities: [], total: 0, error: null });
    rpc.mockResolvedValueOnce({ error: { code: "PGRST202", message: "sensitive" } });
    expect((await readPlatformActivity()).error).toMatch(/migration/);
    rpc.mockResolvedValueOnce({ error: { code: "42501", message: "sensitive" } });
    expect((await readPlatformActivity()).error).toBe("Activity could not be loaded. Please try again later.");
  });
  it("preserves bounded server results without replacing their audit details", async () => {
    const event = { source: "platform", event_id: "12", event: "plan.updated", actor_id: null,
      organization_id: null, organization_name: null, reference: null,
      created_at: "2026-12-01T00:00:00Z", details: { previous: { active: false }, current: { active: true } } };
    rpc.mockResolvedValue({ data: { total: 1, activities: [event] }, error: null });
    expect(await readPlatformActivity()).toEqual({ total: 1, activities: [event], error: null });
    rpc.mockResolvedValue({ data: { total: "1", activities: [event] }, error: null });
    expect((await readPlatformActivity()).error).toMatch(/unexpected response/);
  });
});
