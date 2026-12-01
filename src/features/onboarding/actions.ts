"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { requireUser } from "@/features/auth/require-user";
import { cookies } from "next/headers";
const schema = z.object({ businessName: z.string().trim().min(2).max(120), branchName: z.string().trim().min(2).max(120) });
export async function createBusiness(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const { client } = await requireUser();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Business and branch names must contain 2–120 characters." };
  const plan = form.get("plan");
  const selected = typeof plan === "string" && ["starter", "professional", "enterprise"].includes(plan) ? plan : null;
  const { error } = await client.rpc("create_business", { p_name: parsed.data.businessName, p_branch_name: parsed.data.branchName, ...(selected ? { p_plan_code: selected } : {}) });
  if (error) return { error: "Your business could not be created. Please try again." };
  if (!selected || selected === "starter") (await cookies()).delete("zyro_pricing_intent");
  redirect(selected && selected !== "starter" ? "/workspace/settings/subscription" : "/workspace");
}
