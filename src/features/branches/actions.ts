"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { ACTIVE_BRANCH_COOKIE, accessibleBranches, pickBranch } from "@/lib/branch";

/** Remember the working branch. Anything that is not an accessible branch clears the preference. */
export async function setActiveBranch(branchId: string): Promise<void> {
  const { client, organizationId } = await requireWorkspace();
  const parsed = z.uuid().safeParse(branchId);
  const store = await cookies();
  const branch = parsed.success ? pickBranch(await accessibleBranches(client, organizationId), parsed.data) : null;
  if (!branch) store.delete(ACTIVE_BRANCH_COOKIE);
  else store.set(ACTIVE_BRANCH_COOKIE, branch.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/workspace", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/workspace", "layout");
}

/** Form-friendly wrapper used by the branch selector. */
export async function chooseBranch(form: FormData): Promise<void> {
  await setActiveBranch(String(form.get("branchId") ?? ""));
}
