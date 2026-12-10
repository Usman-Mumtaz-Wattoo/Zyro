"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { hashStaffInvite, staffInviteDetails, staffInviteToken } from "./invite-setup";

export type SetupState = { error?: string; confirmationSent?: boolean };

export async function openEmailedInvitation(token: string, access: string, refresh: string): Promise<SetupState> {
  if (!staffInviteToken.safeParse(token).success || typeof access !== "string" || typeof refresh !== "string" || !access || !refresh) {
    return { error: "Open the latest email invitation to continue." };
  }
  try {
    const client = await createClient();
    const invite = await staffInviteDetails(client, token);
    if (!invite) return { error: "This invitation has expired or was revoked." };
    const { data, error } = await client.auth.getUser(access);
    if (error || !data.user?.email_confirmed_at || data.user.email?.toLowerCase() !== invite.email) {
      return { error: "This email link could not verify the invited account. Request a new verification link." };
    }
    const session = await client.auth.setSession({ access_token: access, refresh_token: refresh });
    if (session.error) return { error: "This email link has expired. Request a new verification link." };
  } catch {
    return { error: "Team setup is temporarily unavailable. Try again." };
  }
  redirect(`/invite?token=${token}`);
}

export async function verifyInvitedEmail(_state: SetupState, form: FormData): Promise<SetupState> {
  const token = staffInviteToken.safeParse(form.get("token"));
  if (!token.success) return { error: "This invitation link is invalid." };

  try {
    const siteUrl = process.env.SITE_URL?.trim();
    if (!siteUrl && process.env.NODE_ENV === "production") throw new Error("SITE_URL is required");
    const base = new URL(siteUrl || "http://localhost:3000");
    if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname))) {
      throw new Error("Invalid site URL");
    }

    const client = await createClient();
    const invite = await staffInviteDetails(client, token.data);
    if (!invite) return { error: "This invitation has expired or is unavailable. Ask your business owner for a new link." };
    const callback = new URL("/auth/callback", base);
    callback.searchParams.set("next", `/invite?token=${token.data}`);
    const { error } = await client.auth.signInWithOtp({
      email: invite.email,
      options: { emailRedirectTo: callback.href, shouldCreateUser: !invite.existing_account },
    });
    if (error) return { error: "Unable to send the verification email. Try again in a moment." };
    return { confirmationSent: true };
  } catch {
    return { error: "Email verification is temporarily unavailable. Please try again." };
  }
}

export async function setInvitedPassword(_state: SetupState, form: FormData): Promise<SetupState> {
  const token = staffInviteToken.safeParse(form.get("token"));
  if (!token.success) return { error: "This invitation link is invalid." };
  const password = z.string().min(8).max(128).safeParse(form.get("password"));
  if (!password.success || password.data !== form.get("confirm")) return { error: "Enter matching passwords with at least 8 characters." };

  try {
    const client = await createClient();
    const invite = await staffInviteDetails(client, token.data);
    const { data: session, error: sessionError } = await client.auth.getUser();
    if (!invite || sessionError || !session.user?.email_confirmed_at || session.user.email?.toLowerCase() !== invite.email) {
      return { error: "Verify the invited email before setting your password." };
    }
    const { error } = await client.auth.updateUser({ password: password.data });
    if (error) return { error: "Unable to save your password. Check the password requirements and try again." };
    const accepted = await client.rpc("accept_staff_invitation", { p_token_hash: hashStaffInvite(token.data) });
    if (accepted.error) return { error: "Your password was saved. Refresh this page to finish accepting the invitation." };
  } catch {
    return { error: "Password setup is temporarily unavailable. Please try again." };
  }
  redirect("/workspace");
}
