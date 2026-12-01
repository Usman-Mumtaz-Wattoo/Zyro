import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireOwner, rpc } = vi.hoisted(() => ({ requireOwner: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/platform/access", () => ({ requireOwner }));
vi.mock("../../src/features/platform/access", () => ({ requireOwner }));
import { userDirectoryRequest, readUserDirectory } from "../../src/features/platform/user-directory";

const userId = "aabbccdd-1234-4567-890a-123456789abc";
beforeEach(() => {
  vi.resetAllMocks();
  requireOwner.mockResolvedValue({ client: { rpc } });
  rpc.mockResolvedValue({ data: { total: 0, users: [] }, error: null });
});

describe("platform user directory", () => {
  it("requires a verified platform owner before requesting Auth identities", async () => {
    requireOwner.mockRejectedValue(new Error("MFA required"));
    await expect(readUserDirectory()).rejects.toThrow("MFA required");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("scopes reads to the read-only RPC and bounds search and pagination", async () => {
    const request = userDirectoryRequest("  @example.com  ", "3");
    await readUserDirectory(request.query, request.currentPage);
    expect(rpc).toHaveBeenCalledWith("platform_user_directory", {
      p_search: "@example.com", p_user: null, p_limit: 20, p_offset: 40,
    });
    expect(userDirectoryRequest("a".repeat(200), "999").query).toHaveLength(100);
    expect(userDirectoryRequest("", "999").currentPage).toBe(1);
    expect(userDirectoryRequest("", "501").currentPage).toBe(501);
  });
  it("accepts only UUIDs for direct user details", async () => {
    expect(userDirectoryRequest("", "1", "not-a-uuid").validId).toBe(false);
    expect(userDirectoryRequest("", "1", userId).validId).toBe(true);
    await readUserDirectory("", 1, userId);
    expect(rpc).toHaveBeenCalledWith("platform_user_directory", {
      p_search: "", p_user: userId, p_limit: 1, p_offset: 0,
    });
  });
  it("preserves an empty directory without fabricated accounts", async () => {
    expect(await readUserDirectory()).toEqual({ total: 0, users: [], error: null });
  });
  it("handles a missing migration separately from other errors without logging sensitive details", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "PGRST202", message: "secret" } });
    expect((await readUserDirectory()).error).toContain("migration");
    rpc.mockResolvedValueOnce({ error: { code: "42501", message: "user@example.invalid" } });
    expect((await readUserDirectory()).error).toBe("User information could not be loaded. Please try again later.");
  });
  it("rejects malformed responses instead of displaying invented user records", async () => {
    rpc.mockResolvedValue({ data: { total: "7", users: [] }, error: null });
    expect((await readUserDirectory()).error).toContain("unexpected response");
  });
});
