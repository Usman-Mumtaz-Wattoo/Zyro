import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkOwner, isInvitedOwnerIdentity } from "../../src/features/platform/policy";
import { inviteTokens, authRedirectTokens, isExpiredAuthLink } from "../../src/features/platform/invitation-fragment";
import { NextRequest } from "next/server";

const { client, config, cookieGet } = vi.hoisted(() => ({
  client: { auth: { getUser: vi.fn(), signOut: vi.fn(), signInWithPassword: vi.fn(), updateUser: vi.fn(), exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn(), mfa: { enroll: vi.fn(), challengeAndVerify: vi.fn() } }, rpc: vi.fn(), from: vi.fn() },
  config: vi.fn(), cookieGet: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));
vi.mock("@/lib/supabase/config", () => ({ getSupabaseConfig: config }));
vi.mock("next/headers", async importOriginal => ({ ...await importOriginal<typeof import("next/headers")>(), cookies: async () => ({ get: cookieGet }) }));
vi.mock("@/features/auth/invite-next", async () => import("../../src/features/auth/invite-next"));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error("redirect " + path); },
  notFound: () => { throw new Error("404"); },
}));
vi.mock("@/features/platform/access", async () => import("../../src/features/platform/access"));
import { afterSignIn, requireOwner } from "../../src/features/platform/access";
import { GET } from "../../src/app/api/platform-admin/session/route";
import { beginEnrollment, verifyOwnerCode } from "../../src/features/platform/mfa-actions";
import { signIn, signOut, updatePassword } from "../../src/features/auth/actions";
import { invitationNext } from "../../src/features/auth/invite-next";
import { GET as authCallback } from "../../src/app/auth/callback/route";

const identity = { id:"owner-id", email:"owner@example.invalid", email_confirmed_at:"2026-01-01", factors:[] };
const record = { user_id:identity.id, email:identity.email, mfa:true };
const testClient = client as unknown as Parameters<typeof afterSignIn>[0];
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv("ZYRO_PLATFORM_OWNER_EMAIL", identity.email);
  config.mockReturnValue(true);
  cookieGet.mockReturnValue(undefined);
  client.auth.getUser.mockResolvedValue({data:{user:identity}});
  client.rpc.mockResolvedValue({data:record});
  client.auth.signInWithPassword.mockResolvedValue({error:null});
});

describe("Control Center operation authorization",()=>{
  it("returns a paid-plan chooser to onboarding without redirecting a cashier there", async () => {
    client.auth.getUser.mockResolvedValue({data:{user:{ ...identity, id:"member-1", email:"member@business.test" }}});
    cookieGet.mockReturnValue({value:"professional:yearly"});
    const membership = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data:[{ role:"CASHIER" }], error:null }) };
    client.from.mockReturnValue(membership);
    expect(await afterSignIn(testClient,"/workspace")).toBe("/workspace");
    membership.limit.mockResolvedValue({data:[{role:"OWNER"}],error:null});
    expect(await afterSignIn(testClient,"/workspace")).toBe("/onboarding");
    membership.limit.mockResolvedValue({data:[],error:null});
    expect(await afterSignIn(testClient,"/workspace")).toBe("/onboarding");
  });
  it("only recognizes complete invitation fragments and never treats an email match as authorization", async () => {
    expect(inviteTokens("#type=invite&access_token=a&refresh_token=b")).toEqual({ access_token: "a", refresh_token: "b" });
    expect(inviteTokens("#type=recovery&access_token=a&refresh_token=b")).toBeNull();
    expect(inviteTokens("#type=invite&access_token=a")).toBeNull();
    expect(authRedirectTokens("#type=recovery&access_token=a&refresh_token=b")).toEqual({type:"recovery", access_token:"a", refresh_token:"b"});
    expect(isExpiredAuthLink("#error=access_denied&error_code=otp_expired")).toBe(true);
    expect(isInvitedOwnerIdentity(identity,identity.email)).toBe(true);
    client.rpc.mockResolvedValue({ data: null });
    await expect(requireOwner()).rejects.toThrow("404");
  });
  it("verifies the invited token hash and routes an unprovisioned owner to account acceptance", async () => {
    client.auth.verifyOtp.mockResolvedValue({ error: null });
    client.rpc.mockResolvedValue({ data: null });
    const response = await authCallback(new NextRequest("http://localhost:3000/auth/callback?type=invite&token_hash=hash"));
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({ type:"invite", token_hash:"hash" });
    expect(response.headers.get("location")).toBe("http://localhost:3000/platform-invite");
  });
  it("rejects an invalid invitation token without opening an account session", async () => {
    client.auth.verifyOtp.mockResolvedValue({ error: { message: "expired" } });
    const response = await authCallback(new NextRequest("http://localhost:3000/auth/callback?type=invite&token_hash=expired"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=confirmation");
  });
  it("verifies a recovery token hash before opening password setup", async () => {
    client.auth.verifyOtp.mockResolvedValue({error:null});
    const response = await authCallback(new NextRequest("http://localhost:3000/auth/callback?type=recovery&token_hash=hash"));
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({type:"recovery",token_hash:"hash"});
    expect(response.headers.get("location")).toBe("http://localhost:3000/account/update-password");
    client.auth.verifyOtp.mockResolvedValue({error:{message:"expired"}});
    const failure=await authCallback(new NextRequest("http://localhost:3000/auth/callback?type=recovery&token_hash=expired"));
    expect(failure.headers.get("location")).toBe("http://localhost:3000/login?error=confirmation");
  });
  it("routes a confirmed but unprovisioned owner away from tenant onboarding",async()=>{
    client.rpc.mockResolvedValue({data:null});
    expect(await afterSignIn(testClient,"/workspace")).toBe("/platform-invite");
    expect(await afterSignIn(testClient,"/account/update-password")).toBe("/account/update-password");
  });
  it("returns a successful password update to invitation setup without granting access",async()=>{
    client.rpc.mockResolvedValue({data:null});
    client.auth.updateUser.mockResolvedValue({error:null});
    const form=new FormData();form.set("password","a-strong-passphrase");form.set("confirm","a-strong-passphrase");
    await expect(updatePassword({},form)).rejects.toThrow("redirect /platform-invite?updated=1");
    await expect(requireOwner()).rejects.toThrow("404");
  });
  it("rejects a stale Auth session even if the provider returns a user alongside an error",async()=>{
    client.auth.getUser.mockResolvedValue({data:{user:identity},error:{message:"JWT expired"}});
    const form=new FormData();form.set("password","a-strong-passphrase");form.set("confirm","a-strong-passphrase");
    expect((await updatePassword({},form)).error).toMatch(/recovery link/);
    expect(client.auth.updateUser).not.toHaveBeenCalled();
  });
  it("denies an ordinary business account before checking a platform record", async () => {
    client.auth.getUser.mockResolvedValue({ data: { user: { ...identity, id: "business-user", email: "business@example.invalid" } } });
    expect((await GET()).status).toBe(403);
    await expect(requireOwner()).rejects.toThrow("404");
    expect(client.rpc).not.toHaveBeenCalled();
  });
  it("redirects to login only after successful global logout", async () => {
    client.auth.signOut.mockResolvedValue({ error: null });
    await expect(signOut()).rejects.toThrow("redirect /login");
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
  });
  it("offers retry when Auth rejects logout", async () => {
    client.auth.signOut.mockResolvedValue({ error: { message: "private provider detail" } });
    await expect(signOut()).rejects.toThrow("redirect /logout");
  });
  it("offers retry after a transport failure and can subsequently sign out", async () => {
    client.auth.signOut.mockRejectedValueOnce(new Error("network failure"));
    await expect(signOut()).rejects.toThrow("redirect /logout");
    client.auth.signOut.mockResolvedValue({ error: null });
    await expect(signOut()).rejects.toThrow("redirect /login");
  });
  it("rejects an expired session even when Auth returns a user alongside an error", async () => {
    client.auth.getUser.mockResolvedValue({ data: { user: identity }, error: { message: "JWT expired" } });
    expect((await GET()).status).toBe(401);
    await expect(requireOwner()).rejects.toThrow("redirect /login");
    await expect(beginEnrollment()).rejects.toThrow("redirect /login");
    expect(client.rpc).not.toHaveBeenCalled();
  });
  it("rechecks revocation on the next request and denies direct MFA actions", async () => {
    expect((await GET()).status).toBe(200);
    client.rpc.mockResolvedValue({ data: null });
    expect((await GET()).status).toBe(403);
    await expect(requireOwner()).rejects.toThrow("404");
    await expect(verifyOwnerCode({}, new FormData())).rejects.toThrow("404");
    expect(client.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
  });
  it("does not enroll a replacement factor to bypass an existing authenticator", async () => {
    client.rpc.mockResolvedValue({ data: { ...record, mfa: false } });
    client.auth.getUser.mockResolvedValue({ data: { user: { ...identity, factors: [{ id: "existing", status: "verified", factor_type: "totp" }] } } });
    expect((await beginEnrollment()).error).toBeTruthy();
    expect(client.auth.mfa.enroll).not.toHaveBeenCalled();
    expect((await GET()).status).toBe(403);
  });
  it("keeps ordinary invitations intact with owner configuration enabled", async () => {
    client.auth.getUser.mockResolvedValue({ data: { user: { ...identity, email: "staff@example.invalid" } } });
    const next = "/invite?token=" + "a".repeat(64);
    expect(await afterSignIn(testClient, next)).toBe(next);
  });
  it("routes the confirmed, provisioned AAL2 owner and permits the protected session API",async()=>{
    expect(await afterSignIn(testClient,"/workspace")).toBe("/platform-admin");
    expect((await requireOwner()).user.id).toBe(identity.id);
    expect((await GET()).status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith("zyro_owner_session");
  });
  it.each(["OWNER","MANAGER","CASHIER","INVENTORY_MANAGER","ACCOUNTANT"])("keeps tenant %s in their normal destination",async role=>{
    client.auth.getUser.mockResolvedValue({data:{user:{...identity,id:"staff",email:"staff@example.invalid",user_metadata:{role,platform_admin:true}}}});
    expect(await afterSignIn(testClient,"/workspace")).toBe("/workspace");
    await expect(requireOwner()).rejects.toThrow("404");
    expect((await GET()).status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });
  it("returns 401 and redirects signed-out visitors to sign-in",async()=>{
    client.auth.getUser.mockResolvedValue({data:{user:null},error:{message:"expired"}});
    expect((await GET()).status).toBe(401);
    await expect(requireOwner()).rejects.toThrow("redirect /login");
  });
  it("preserves recovery and tenant invitation routing",async()=>{
    expect(await afterSignIn(testClient,"/account/update-password")).toBe("/account/update-password");
    expect(invitationNext("/platform-admin?role=owner")).toBe("/workspace");
    vi.stubEnv("ZYRO_PLATFORM_OWNER_EMAIL","");
    const next="/invite?token="+"a".repeat(64);
    expect(await afterSignIn(testClient,next)).toBe(next);
    expect((await GET()).status).toBe(403);
  });
  it.each([null,{...record,user_id:"different"},{...record,email:"different@example.invalid"},{...record,mfa:"true"}])("rejects missing or mismatched provisioning",async data=>{
    client.rpc.mockResolvedValue({data});
    expect((await GET()).status).toBe(403);
  });
  it("fails closed on a failed database lookup",async()=>{
    client.rpc.mockResolvedValue({data:null,error:{message:"unavailable"}});
    expect((await GET()).status).toBe(403);
  });
  it("rejects unconfirmed and anonymous identities even with a matching email",async()=>{
    for(const user of [{...identity,email_confirmed_at:undefined},{...identity,is_anonymous:true}]){
      expect(await checkOwner(user,identity.email,async()=>record)).toBe("denied");
    }
  });
  it("requires MFA for direct and normal entry",async()=>{
    client.rpc.mockResolvedValue({data:{...record,mfa:false}});
    expect(await afterSignIn(testClient,"/workspace")).toBe("/platform-verification");
    await expect(requireOwner()).rejects.toThrow("redirect /platform-verification");
    expect((await GET()).status).toBe(403);
  });
  it("ignores caller-supplied roles and refuses to verify a different factor",async()=>{
    client.rpc.mockResolvedValue({data:{...record,mfa:false}});
    const form=new FormData();
    form.set("factorId","someone-elses-factor"); form.set("code","123456"); form.set("role","platform_owner");
    expect((await verifyOwnerCode({},form)).error).toBeTruthy();
    expect(client.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
  });
  it("denies a direct enrollment action from an unprovisioned identity",async()=>{
    client.rpc.mockResolvedValue({data:null});
    await expect(beginEnrollment()).rejects.toThrow("404");
    expect(client.auth.mfa.enroll).not.toHaveBeenCalled();
  });
});

describe("password sign-in entry point",()=>{
  function credentials() {
    const form=new FormData();
    form.set("email",identity.email);
    form.set("password","test-only-password");
    form.set("next","/platform-admin");
    form.set("platform_admin","true");
    return form;
  }
  it("sends the provisioned owner to MFA on password sign-in",async()=>{
    client.rpc.mockResolvedValue({data:{...record,mfa:false}});
    await expect(signIn({},credentials())).rejects.toThrow("redirect /platform-verification");
  });
  it("sends an unprovisioned verified owner to invitation setup",async()=>{
    client.rpc.mockResolvedValue({data:null});
    await expect(signIn({},credentials())).rejects.toThrow("redirect /platform-invite");
  });
  it("retains normal POS routing for an unprovisioned tenant account",async()=>{
    client.auth.getUser.mockResolvedValue({data:{user:{...identity,email:"tenant@example.invalid"}}});
    await expect(signIn({},credentials())).rejects.toThrow("redirect /workspace");
  });
  it("does not inspect administrator eligibility after a rejected password",async()=>{
    client.auth.signInWithPassword.mockResolvedValue({error:{message:"invalid"}});
    expect((await signIn({},credentials())).error).toBeTruthy();
    expect(client.rpc).not.toHaveBeenCalled();
  });
  it("verifies an enrolled factor through Supabase and rechecks assurance on entry",async()=>{
    const form=new FormData();
    form.set("code","123456");form.set("factorId","own-factor");
    client.auth.getUser.mockResolvedValue({data:{user:{...identity,factors:[{id:"own-factor",status:"verified",factor_type:"totp"}]}}});
    client.rpc.mockResolvedValue({data:{...record,mfa:false}});
    client.auth.mfa.challengeAndVerify.mockResolvedValue({error:null});
    await expect(verifyOwnerCode({},form)).rejects.toThrow("redirect /platform-admin");
    expect(client.auth.mfa.challengeAndVerify).toHaveBeenCalledWith({factorId:"own-factor",code:"123456"});
    expect((await GET()).status).toBe(403);
  });
});
