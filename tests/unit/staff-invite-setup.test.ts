import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openEmailedInvitation, setInvitedPassword, verifyInvitedEmail } from "@/features/staff/setup-action";
import { hashStaffInvite } from "@/features/staff/invite-setup";

const { rpc, signInWithOtp, updateUser, getUser, setSession } = vi.hoisted(() => ({
  rpc: vi.fn(), signInWithOtp: vi.fn(), updateUser: vi.fn(), getUser: vi.fn(), setSession: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, auth: { signInWithOtp, updateUser, getUser, setSession } }) }));

const token = "ab".repeat(32);
const invite = { email: "teammate@example.test", role: "MANAGER", existing_account: false, needs_password: false };

function setupForm() {
  const form = new FormData();
  form.set("token", token);
  form.set("email", "wrong@example.test");
  form.set("password", "example-test-password");
  form.set("confirm", "example-test-password");
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SITE_URL", "https://zyro.example.test");
  rpc.mockResolvedValue({ data: invite, error: null });
  signInWithOtp.mockResolvedValue({ error: null });
  updateUser.mockResolvedValue({ error: null });
  getUser.mockResolvedValue({ data: { user: { email: invite.email, email_confirmed_at: "today" } }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

it("sends verification to the invited address without accepting a password", async () => {
  expect(await verifyInvitedEmail({}, setupForm())).toEqual({ confirmationSent: true });
  expect(rpc).toHaveBeenCalledWith("staff_invitation_preview", { p_token_hash: hashStaffInvite(token) });
  expect(signInWithOtp).toHaveBeenCalledWith({
    email: invite.email,
    options: { emailRedirectTo: `https://zyro.example.test/auth/callback?next=${encodeURIComponent(`/invite?token=${token}`)}`, shouldCreateUser: true },
  });
  expect(updateUser).not.toHaveBeenCalled();
});

it("does not change a password before the right account is verified", async () => {
  getUser.mockResolvedValueOnce({ data: { user: { email: "other@example.test", email_confirmed_at: "today" } }, error: null });
  expect((await setInvitedPassword({}, setupForm())).error).toContain("Verify");
  expect(updateUser).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalledWith("accept_staff_invitation", expect.anything());
});

it("sets the verified user's new password and accepts the same invitation", async () => {
  rpc.mockResolvedValueOnce({ data: { ...invite, existing_account: true, needs_password: true }, error: null });
  await expect(setInvitedPassword({}, setupForm())).rejects.toThrow("/workspace");
  expect(updateUser).toHaveBeenCalledWith({ password: "example-test-password" });
  expect(rpc).toHaveBeenCalledWith("accept_staff_invitation", { p_token_hash: hashStaffInvite(token) });
});

it("verifies the emailed identity before installing a recipient session", async () => {
  getUser.mockResolvedValue({ data: { user: { email: "other@example.test", email_confirmed_at: "today" } }, error: null });
  expect((await openEmailedInvitation(token, "access", "refresh")).error).toContain("verify");
  expect(setSession).not.toHaveBeenCalled();
  getUser.mockResolvedValue({ data: { user: { email: invite.email, email_confirmed_at: "today" } }, error: null });
  setSession.mockResolvedValue({ error: null });
  await expect(openEmailedInvitation(token, "access", "refresh")).rejects.toThrow(`/invite?token=${token}`);
  expect(setSession).toHaveBeenCalledWith({ access_token: "access", refresh_token: "refresh" });
});
