import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

export function getPublicInvitationOrigin() {
  try {
    const site = new URL(process.env.SITE_URL?.trim() || "");
    const local = ["localhost", "127.0.0.1"].includes(site.hostname);
    if (site.username || site.password) return null;
    return site.protocol === "https:" || (local && site.protocol === "http:") ? site.origin : null;
  } catch {
    return null;
  }
}

export function getInvitationEmailConfig() {
  const config = getSupabaseConfig();
  const origin = getPublicInvitationOrigin();
  return config && origin ? { ...config, origin } : null;
}

export async function sendInvitationEmail(
  config: NonNullable<ReturnType<typeof getInvitationEmailConfig>>,
  invitation: { email: string; path: string },
) {
  // The recipient may open this email on another device. Never attach the owner's cookies.
  const sender = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" },
  });
  const destination = new URL(invitation.path, config.origin);
  destination.searchParams.set("delivery", "email");
  try {
    const { error } = await sender.auth.signInWithOtp({
      email: invitation.email,
      options: { shouldCreateUser: true, emailRedirectTo: destination.href },
    });
    return !error;
  } catch {
    return false;
  }
}
