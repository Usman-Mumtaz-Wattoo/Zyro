"use server";import{z}from"zod";import{revalidatePath}from"next/cache";import{requireWorkspace}from"@/lib/permissions/workspace";
import { createHash, randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { requireUser } from "@/features/auth/require-user";
import { getInvitationEmailConfig, getPublicInvitationOrigin, sendInvitationEmail } from "./invitation-email";
export type StaffState={error?:string;message?:string};
export async function addStaff(_s:StaffState,f:FormData):Promise<StaffState>{const{client,organizationId}=await requireWorkspace("staff.write");const branchIds=f.getAll("branchIds");const p=z.object({email:z.email().max(254),role:z.enum(["MANAGER","CASHIER","INVENTORY_MANAGER","ACCOUNTANT"]),branchIds:z.array(z.uuid()).min(1).max(100)}).safeParse({email:f.get("email"),role:f.get("role"),branchIds});if(!p.success)return{error:"Enter a valid email, role and at least one branch."};const{error}=await client.rpc("add_staff_member",{p_organization_id:organizationId,p_email:p.data.email,p_role:p.data.role,p_branch_ids:p.data.branchIds});if(error)return{error:error.code==="42501"?"Only the business owner can grant staff access.":"A confirmed user account and active branch are required. Check the email and try again."};revalidatePath("/workspace/staff");return{message:"Staff access updated and audited."};}

export type InvitationState = { error?: string; message?: string; invitePath?: string; recipientEmail?: string; inviteOrigin?: string };
export async function createInvitation(_state: InvitationState, form: FormData): Promise<InvitationState> {
  const { client, organizationId, role } = await requireWorkspace("staff.invite");
  if (role !== "OWNER" && (role !== "MANAGER" || form.get("role") !== "CASHIER")) return { error: "Managers can invite cashiers only to their assigned branches." };
  const parsed = z.object({ email: z.string().trim().toLowerCase().pipe(z.email().max(254)), role: z.enum(["MANAGER","CASHIER","INVENTORY_MANAGER","ACCOUNTANT"]), branchIds: z.array(z.uuid()).min(1).max(100) })
    .safeParse({ email: form.get("email"), role: form.get("role"), branchIds: form.getAll("branchIds") });
  if (!parsed.success) return { error: "Enter a valid email, role, and at least one branch." };
  const openDraft = form.get("delivery") === "draft";
  const emailConfig = role === "OWNER" && !openDraft ? getInvitationEmailConfig() : null;
  if (role === "OWNER" && !openDraft && !emailConfig) return { error: "Automatic delivery is unavailable. Use Create invitation to open a draft in Gmail." };
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { data: invitationId, error } = await client.rpc("create_staff_invitation", { p_organization_id: organizationId,
    p_email: parsed.data.email, p_role: parsed.data.role, p_branch_ids: parsed.data.branchIds, p_token_hash: tokenHash });
  if (error) return { error: error.code === "42501" ? "Only the business owner can invite team members." : "Could not create the invitation. Check the selected branches and try again." };
  const invitePath = `/invite?token=${token}`;
  if (emailConfig) {
    if (typeof invitationId !== "string") return { error: "Unable to confirm the invitation was created. Check Pending invitations before trying again." };
    const sent = await sendInvitationEmail(emailConfig, { email: parsed.data.email, path: invitePath });
    if (!sent) {
      const { error: revokeError } = await client.rpc("revoke_staff_invitation", {
        p_organization_id: organizationId, p_invitation_id: invitationId,
      });
      revalidatePath("/workspace/staff");
      return { error: revokeError
        ? "Email delivery could not be confirmed. Check Pending invitations before trying again."
        : "Email delivery could not be confirmed, so this invitation was revoked. Please try again." };
    }
    revalidatePath("/workspace/staff");
    return { message: `Invitation email requested for ${parsed.data.email}. Ask them to open the latest email to join.` };
  }
  revalidatePath("/workspace/staff");
  if (role === "OWNER") return {
    message: "Invitation created. Open it in Gmail, then send it to your teammate. The link expires in 7 days.",
    invitePath,
    recipientEmail: parsed.data.email,
    inviteOrigin: getPublicInvitationOrigin() ?? undefined,
  };
  return { message: "Invite created. Share this link with the person using the selected email. It expires in 7 days and is shown only now.", invitePath };
}

export async function acceptInvitation(_state: InvitationState, form: FormData): Promise<InvitationState> {
  const { client } = await requireUser();
  const token = z.string().regex(/^[0-9a-f]{64}$/).safeParse(form.get("token"));
  if (!token.success) return { error: "This invitation link is invalid." };
  const tokenHash = createHash("sha256").update(token.data).digest("hex");
  const { error } = await client.rpc("accept_staff_invitation", { p_token_hash: tokenHash });
  if (error) return { error: error.code === "42501" ? "Confirm your email address before accepting." : "This invitation is unavailable for your account. Check the email, expiry, or existing business access." };
  redirect("/workspace");
}

export async function revokeInvitation(form: FormData): Promise<void> {
  const { client, organizationId, role } = await requireWorkspace("staff.invite");
  if (role !== "OWNER") throw new Error("Owner access required");
  const id = z.uuid().safeParse(form.get("invitationId"));
  if (!id.success) throw new Error("Invalid invitation");
  const { error } = await client.rpc("revoke_staff_invitation", { p_organization_id: organizationId, p_invitation_id: id.data });
  if (error) throw new Error("Unable to revoke this invitation");
  revalidatePath("/workspace/staff");
}
