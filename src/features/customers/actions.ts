"use server";
import {z}from"zod";
import {revalidatePath}from"next/cache";
import {requireWorkspace}from"@/lib/permissions/workspace";
export type CustomerState={error?:string;message?:string};
export async function saveCustomer(_state:CustomerState,form:FormData):Promise<CustomerState>{
 const {client,organizationId}=await requireWorkspace("sales.read");
 const parsed=z.object({name:z.string().trim().min(2).max(160),phone:z.string().trim().max(32),email:z.union([z.literal(""),z.email().max(254)])}).safeParse(Object.fromEntries(form));
 if(!parsed.success)return{error:"Enter a name and valid phone or email."};
 if(!parsed.data.phone&&!parsed.data.email)return{error:"Add a phone number or email so you can find this customer later."};
 const {error}=await client.rpc("save_customer",{p_organization_id:organizationId,p_customer_id:null,p_full_name:parsed.data.name,p_phone:parsed.data.phone||null,p_email:parsed.data.email||null});
 if(error)return{error:error.code==="23505"?"A customer with this phone or email already exists.":"Customer could not be saved. Check the details and try again."};
 revalidatePath("/workspace/customers");return{message:"Customer saved."};
}
