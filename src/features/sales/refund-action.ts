"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
export type RefundState={error?:string;refundId?:string;amount?:string};
export async function processRefund(_state:RefundState,form:FormData):Promise<RefundState>{
 const {client,organizationId}=await requireWorkspace("sales.refund");
 let items:unknown;try{items=JSON.parse(String(form.get("items")??""));}catch{return{error:"Return items are invalid."};}
 const parsed=z.object({branchId:z.uuid(),saleId:z.uuid(),key:z.uuid(),method:z.enum(["cash","card","bank_transfer"]),reason:z.string().trim().min(3).max(240),restock:z.enum(["true","false"]),items:z.array(z.object({saleItemId:z.uuid(),quantity:z.number().int().min(1).max(9999)})).min(1).max(100)}).safeParse({branchId:form.get("branchId"),saleId:form.get("saleId"),key:form.get("key"),method:form.get("method"),reason:form.get("reason"),restock:form.get("restock"),items});
 if(!parsed.success)return{error:"Select the returned quantities and provide a reason."};
 const v=parsed.data;const {data,error}=await client.rpc("process_refund",{p_organization_id:organizationId,p_branch_id:v.branchId,p_sale_id:v.saleId,p_idempotency_key:v.key,p_method:v.method,p_reason:v.reason,p_restock:v.restock==="true",p_items:v.items});
 if(error)return{error:error.code==="42501"?"Your role cannot process refunds for this branch.":"Return could not be completed. Check remaining quantities and paid amount."};
 const result=data as{refund_id:string;amount_minor:number};revalidatePath(`/workspace/sales/${v.saleId}`);revalidatePath("/workspace/sales");revalidatePath("/workspace/catalog");
 return{refundId:result.refund_id,amount:String(result.amount_minor)};
}
