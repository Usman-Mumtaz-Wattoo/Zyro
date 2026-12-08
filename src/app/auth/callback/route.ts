import {NextRequest,NextResponse}from"next/server";
import{createClient}from"@/lib/supabase/server";
import { afterSignIn } from "@/features/platform/access";
import { invitationNext } from "@/features/auth/invite-next";
export async function GET(request:NextRequest){
 const code=request.nextUrl.searchParams.get("code");
 const rawNext=request.nextUrl.searchParams.get("next")??"/workspace";
 const next=rawNext==="/onboarding"||rawNext==="/account/update-password"||rawNext==="/platform-invite"?rawNext:invitationNext(rawNext);
 if(code){
  const client=await createClient();
  const {error}=await client.auth.exchangeCodeForSession(code);
  if(!error)return NextResponse.redirect(new URL(await afterSignIn(client,next),request.url));
 }
 const tokenHash=request.nextUrl.searchParams.get("token_hash");
 if(!code && tokenHash && request.nextUrl.searchParams.get("type")==="invite"){
  const client=await createClient();
  const {error}=await client.auth.verifyOtp({token_hash:tokenHash,type:"invite"});
  if(!error)return NextResponse.redirect(new URL(await afterSignIn(client,"/platform-invite"),request.url));
 }
 if(!code && tokenHash && request.nextUrl.searchParams.get("type")==="recovery"){
  const client=await createClient();
  const {error}=await client.auth.verifyOtp({token_hash:tokenHash,type:"recovery"});
  if(!error)return NextResponse.redirect(new URL("/account/update-password",request.url));
 }
 if(next.startsWith("/invite?token="))return NextResponse.redirect(new URL(`${next}&verification=expired`,request.url));
 return NextResponse.redirect(new URL("/login?error=confirmation",request.url));
}
