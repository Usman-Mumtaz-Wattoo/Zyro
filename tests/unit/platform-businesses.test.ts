import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireOwner, rpc } = vi.hoisted(() => ({ requireOwner: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/platform/access", () => ({ requireOwner }));
vi.mock("../../src/features/platform/access", () => ({ requireOwner }));
import { directoryRequest, readBusinessDirectory } from "../../src/features/platform/business-directory";

const id = "aabbccdd-1234-4567-890a-123456789abc";
beforeEach(() => {
  vi.resetAllMocks();
  requireOwner.mockResolvedValue({ client: { rpc } });
  rpc.mockResolvedValue({ data: { total: 0, businesses: [] }, error: null });
});

describe("platform business directory", () => {
  it("requires the verified platform owner before querying businesses", async () => {
    requireOwner.mockRejectedValue(new Error("Owner access denied"));
    await expect(readBusinessDirectory()).rejects.toThrow("Owner access denied");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("calls only the fixed platform RPC with bounded search and pagination", async () => {
    const params = directoryRequest("  Cafe  ", "2");
    expect(params).toMatchObject({ query: "Cafe", currentPage: 2 });
    await readBusinessDirectory(params.query, params.currentPage);
    expect(rpc).toHaveBeenCalledWith("platform_business_directory", {
      p_search: "Cafe", p_organization: null, p_limit: 20, p_offset: 20,
    });
    expect(directoryRequest("x".repeat(120), "999").query).toHaveLength(100);
    expect(directoryRequest("", "999").currentPage).toBe(1);
    expect(directoryRequest("", "501").currentPage).toBe(501);
  });
  it("requires a UUID for details and requests one business", async () => {
    expect(directoryRequest(undefined, undefined, "not-a-uuid").validId).toBe(false);
    expect(directoryRequest(undefined, undefined, id).validId).toBe(true);
    await readBusinessDirectory("", 1, id);
    expect(rpc).toHaveBeenCalledWith("platform_business_directory", {
      p_search: "", p_organization: id, p_limit: 1, p_offset: 0,
    });
  });
  it("preserves an empty result without fabricating businesses", async () => {
    expect(await readBusinessDirectory()).toEqual({ total: 0, businesses: [], error: null });
  });
  it("distinguishes a missing migration from other failures without exposing database details", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "PGRST202", message: "sensitive connection string" } });
    expect((await readBusinessDirectory()).error).toContain("migration");
    rpc.mockResolvedValueOnce({ error: { code: "42501", message: "sensitive customer data" } });
    expect((await readBusinessDirectory()).error).toBe("Business information could not be loaded. Please try again later.");
  });
  it("fails safely on an unexpected RPC result", async () => {
    rpc.mockResolvedValue({ data: { businesses: [], total: "not a count" }, error: null });
    expect((await readBusinessDirectory()).error).toContain("unexpected response");
  });
});
