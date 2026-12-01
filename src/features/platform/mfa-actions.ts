"use server";
import { redirect } from "next/navigation";
import { requireOwnerChallenge } from "./access";

export type VerificationState = { error?: string; secret?: string; factorId?: string };

export async function beginEnrollment(): Promise<VerificationState> {
  const { client, user } = await requireOwnerChallenge();
  if (user.factors?.some(f => f.status === "verified")) return { error: "Use your existing authenticator. Contact the project operator if you lost access." };
  const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", issuer: "ZYRO", friendlyName: "ZYRO owner " + crypto.randomUUID().slice(0, 8) });
  if (error) return { error: "Authenticator setup is unavailable. Check MFA settings or ask the operator to clear unused factors." };
  return { factorId: data.id, secret: data.totp.secret };
}

export async function verifyOwnerCode(_state: VerificationState, form: FormData): Promise<VerificationState> {
  const { client, user } = await requireOwnerChallenge();
  const code = String(form.get("code") ?? "").trim();
  const factorId = String(form.get("factorId") ?? "");
  const factors = user.factors ?? [];
  const verified = factors.some(f => f.status === "verified");
  if (!/^\d{6}$/.test(code) || !factors.some(f => f.id === factorId && f.factor_type === "totp" && (!verified || f.status === "verified"))) {
    return { error: "Choose your authenticator and enter its six-digit code." };
  }
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { error: "Verification failed. Try the current code from your authenticator." };
  redirect("/platform-admin");
}
