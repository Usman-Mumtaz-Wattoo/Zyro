"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { afterSignIn } from "@/features/platform/access";
import { invitationNext } from "./invite-next";

export type AuthState = { error?: string; message?: string };
const credentials = z.object({ email: z.email().max(254), password: z.string().min(8).max(128) });

async function authOrigin() {
  const configuredUrl = new URL(process.env.SITE_URL ?? "http://localhost:3000");
  const requestOrigin = (await headers()).get("origin");
  if (requestOrigin) {
    try {
      const origin = new URL(requestOrigin);
      const isLocalDevelopment = ["localhost", "127.0.0.1"].includes(configuredUrl.hostname)
        && ["localhost", "127.0.0.1"].includes(origin.hostname)
        && origin.protocol === "http:" && origin.port === "3000";
      if (origin.origin === configuredUrl.origin || isLocalDevelopment) return origin.origin;
    } catch { /* Use the configured origin. */ }
  }
  return configuredUrl.origin;
}

export async function signIn(_state: AuthState, form: FormData): Promise<AuthState> {
  if (!getSupabaseConfig()) return { error: "The workspace is awaiting its database connection." };
  const parsed = credentials.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter a valid email and a password of at least 8 characters." };
  const client = await createClient();
  const { error } = await client.auth.signInWithPassword(parsed.data);
  if (error) return { error: "Unable to sign in. Check your credentials and email verification." };
  redirect(await afterSignIn(client, invitationNext(form.get("next"))));
}

export async function signInWithGoogle(form: FormData) {
  if (!getSupabaseConfig()) redirect("/login?error=google");
  const client = await createClient();
  const baseUrl = await authOrigin();
  const next = invitationNext(form.get("next"));
  const callback = new URL("/auth/callback", baseUrl);
  if (next !== "/workspace") callback.searchParams.set("next", next);
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.toString() },
  });
  if (error || !data.url) redirect("/login?error=google");
  redirect(data.url);
}

export async function signUp(_state: AuthState, form: FormData): Promise<AuthState> {
  if (!getSupabaseConfig()) return { error: "The workspace is awaiting its database connection." };
  const parsed = credentials.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter a valid email and a password of at least 8 characters." };
  const client = await createClient();
  const baseUrl = await authOrigin();
  const next = invitationNext(form.get("next"));
  const { data, error } = await client.auth.signUp({ ...parsed.data, options: { emailRedirectTo: `${baseUrl}/auth/callback?next=${encodeURIComponent(next === "/workspace" ? "/workspace" : next)}` } });
  if (error) return { error: "Unable to register. Please try again later." };
  if (data.session) redirect(next === "/workspace" ? "/onboarding" : next);
  return { message: "Check your email to confirm your account, then sign in." };
}

export async function requestPasswordReset(_state:AuthState,form:FormData):Promise<AuthState>{
  if(!getSupabaseConfig())return{error:"Password recovery is unavailable until the database is configured."};
  const email=z.email().max(254).safeParse(form.get("email"));
  if(!email.success)return{error:"Enter a valid email address."};
  const client=await createClient();
  const baseUrl=await authOrigin();
  await client.auth.resetPasswordForEmail(email.data,{redirectTo:`${baseUrl}/auth/callback?next=/account/update-password`});
  return{message:"If an account matches that email, a recovery link will arrive shortly."};
}

export async function updatePassword(_state:AuthState,form:FormData):Promise<AuthState>{
  if(!getSupabaseConfig())return{error:"Password recovery is unavailable until the database is configured."};
  const parsed=z.object({password:z.string().min(8).max(128),confirm:z.string().min(8).max(128)}).safeParse(Object.fromEntries(form));
  if(!parsed.success||parsed.data.password!==parsed.data.confirm)return{error:"Passwords must match and contain at least 8 characters."};
  const client=await createClient();const {data,error:userError}=await client.auth.getUser();
  if(userError||!data.user)return{error:"Open the password recovery link from your email again."};
  const {error}=await client.auth.updateUser({password:parsed.data.password});
  if(error)return{error:"Password could not be updated. Request a new recovery link and try again."};
  const destination = await afterSignIn(client, "/workspace");
  redirect(destination === "/platform-invite" ? "/platform-invite?updated=1" : destination);
}

export async function signOut() {
  let failed = false;
  try {
    const client = await createClient();
    const { error } = await client.auth.signOut({ scope: "global" });
    failed = Boolean(error);
  } catch {
    failed = true;
  }
  if (failed) redirect("/logout");
  redirect("/login");
}
