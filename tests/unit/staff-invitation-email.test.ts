import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { createInvitation } from "@/features/staff/actions";

const { rpc, requireWorkspace } = vi.hoisted(() => ({ rpc: vi.fn(), requireWorkspace: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/permissions/workspace", () => ({ requireWorkspace }));
vi.mock("@/features/auth/require-user", () => ({ requireUser: vi.fn() }));

const invitationId = "926cd0e7-35c3-43b0-a8e6-1b64d3098f5a";
const { signInWithOtp } = vi.hoisted(() => ({ signInWithOtp: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithOtp } }) }));

function inviteForm(role = "MANAGER") {
  const form = new FormData();
  form.set("email", "New.Teammate@example.test");
  form.set("role", role);
  form.append("branchIds", "fa53ddac-fb12-4b36-9aa4-d54dfc554920");
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  signInWithOtp.mockResolvedValue({ error: null });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.test");
  vi.stubEnv("SITE_URL", "https://zyro.example.test");
  requireWorkspace.mockResolvedValue({ client: { rpc }, organizationId: "org", role: "OWNER" });
  rpc.mockResolvedValue({ data: invitationId, error: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("business owner invitation email", () => {
  it("creates a recipient-bound draft invitation without an email service", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    const form = inviteForm();
    form.set("delivery", "draft");

    const result = await createInvitation({}, form);

    expect(result.recipientEmail).toBe("new.teammate@example.test");
    expect(result.invitePath).toMatch(/^\/invite\?token=[a-f0-9]{64}$/);
    const token = new URL(result.invitePath!, "https://zyro.example.test").searchParams.get("token")!;
    expect(rpc).toHaveBeenCalledWith("create_staff_invitation", expect.objectContaining({
      p_email: result.recipientEmail,
      p_role: "MANAGER",
      p_token_hash: createHash("sha256").update(token).digest("hex"),
    }));
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("sends the existing acceptance link only to the selected recipient", async () => {


    const result = await createInvitation({}, inviteForm());

    expect(result).toEqual({ message: "Invitation email requested for new.teammate@example.test. Ask them to open the latest email to join." });
    expect(rpc).toHaveBeenCalledWith("create_staff_invitation", expect.objectContaining({
      p_email: "new.teammate@example.test", p_role: "MANAGER", p_token_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    }));
    const params = signInWithOtp.mock.calls[0][0];
    expect(params.email).toBe("new.teammate@example.test");
    const destination = new URL(params.options.emailRedirectTo);
    expect(destination.origin + destination.pathname).toBe("https://zyro.example.test/invite");
    expect(destination.searchParams.get("delivery")).toBe("email");
    const token = destination.searchParams.get("token")!;
    expect(rpc.mock.calls[0][1].p_token_hash).toBe(createHash("sha256").update(token).digest("hex"));
  });
  it("revokes an invitation if the email service rejects it", async () => {
    signInWithOtp.mockResolvedValue({ error: { message: "rate limited" } });

    const result = await createInvitation({}, inviteForm());

    expect(result.error).toContain("revoked");
    expect(rpc).toHaveBeenLastCalledWith("revoke_staff_invitation", { p_organization_id: "org", p_invitation_id: invitationId });
  });

  it("leaves the workspace untouched when delivery is unconfigured or invitation creation fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect((await createInvitation({}, inviteForm())).error).toContain("unavailable");
    expect(rpc).not.toHaveBeenCalled();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    expect((await createInvitation({}, inviteForm())).error).toBeDefined();
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("preserves the cashier-only invitation flow for managers", async () => {
    requireWorkspace.mockResolvedValue({ client: { rpc }, organizationId: "org", role: "MANAGER" });

    expect((await createInvitation({}, inviteForm())).error).toContain("cashiers only");
    expect(rpc).not.toHaveBeenCalled();
    expect((await createInvitation({}, inviteForm("CASHIER"))).invitePath).toMatch(/^\/invite\?token=[a-f0-9]{64}$/);
    expect(signInWithOtp).not.toHaveBeenCalled();
  });
});
