import "server-only";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { cookies } from "next/headers";
import { pricingIntent } from "@/features/subscriptions/pricing-intent";
import { checkOwner, isInvitedOwnerIdentity } from "./policy";

type Client = Awaited<ReturnType<typeof createClient>>;

async function inspect(client: Client) {
  const { data, error } = await client.auth.getUser();
  const user = error ? null : data.user;
  const state = await checkOwner(user, process.env.ZYRO_PLATFORM_OWNER_EMAIL, async () => {
    const result = await client.rpc("zyro_owner_session");
    if (result.error) return null;
    return result.data;
  });
  return { state, user, client };
}

// Request metadata recorded with platform audit events (never used for authorization).
async function auditHeaders(): Promise<Record<string, string>> {
  try {
    const h = await headers();
    const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim().slice(0, 64);
    const agent = (h.get("user-agent") ?? "").replace(/[^\x20-\x7e]/g, "").slice(0, 300);
    return { ...(ip ? { "x-zyro-client-ip": ip } : {}), ...(agent ? { "x-zyro-user-agent": agent } : {}) };
  } catch { return {}; }
}

export async function ownerSession() {
  if (!getSupabaseConfig()) return null;
  return inspect(await createClient({ headers: await auditHeaders() }));
}

export async function requireOwner() {
  const session = await ownerSession();
  if (!session || session.state === "anonymous") redirect("/login");
  if (session.state === "challenge") redirect("/platform-verification");
  if (session.state !== "authorized" || !session.user) notFound();
  return { client: session.client, user: session.user };
}

export async function requireOwnerChallenge() {
  const session = await ownerSession();
  if (!session || session.state === "anonymous") redirect("/login");
  if (session.state === "authorized") redirect("/platform-admin");
  if (session.state !== "challenge" || !session.user) notFound();
  return { client: session.client, user: session.user };
}

export async function afterSignIn(client: Client, fallback: string) {
  if (!process.env.ZYRO_PLATFORM_OWNER_EMAIL?.trim() || fallback === "/account/update-password") return fallback;
  const { state, user } = await inspect(client);
  if (state === "authorized") return "/platform-admin";
  if (state === "challenge") return "/platform-verification";
  if ((fallback === "/workspace" || fallback === "/platform-invite") && isInvitedOwnerIdentity(user,process.env.ZYRO_PLATFORM_OWNER_EMAIL)) return "/platform-invite";
  if (fallback === "/workspace" && user) {
    const [plan, interval] = (await cookies()).get("zyro_pricing_intent")?.value.split(":") ?? [];
    if (pricingIntent(plan, interval)) {
      const { data, error } = await client.from("organization_memberships").select("role").eq("user_id",user.id).eq("active",true).limit(1);
      if (!error && (!data?.length || data[0].role === "OWNER")) return "/onboarding";
    }
  }
  return fallback;
}
