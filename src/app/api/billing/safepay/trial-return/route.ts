import { NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { checkTrialCard, trialSession } from "@/features/subscriptions/trial-card";
import { revalidatePath } from "next/cache";

export async function GET(request: Request) {
  const workspace = await requireWorkspace();
  const base = process.env.SITE_URL?.trim() || new URL(request.url).origin;
  if (workspace.role !== "OWNER") return NextResponse.redirect(new URL("/workspace", base), 303);
  // The stored tracker belongs to the authenticated owner. Ignore URL payment claims.
  let result = "pending";
  try { result = await checkTrialCard(workspace, await trialSession(workspace)); } catch { /* owner can retry */ }
  if (result === "verified") {
    revalidatePath("/workspace", "layout");
    return NextResponse.redirect(new URL("/workspace/welcome", base), 303);
  }
  return NextResponse.redirect(new URL(`/trial-card?result=${result}`, base), 303);
}
