import { ownerSession } from "@/features/platform/access";

export async function GET() {
  const session = await ownerSession();
  const headers = { "Cache-Control": "private, no-store" };
  if (!session || session.state === "anonymous") return new Response(null,{status:401,headers});
  if (session.state !== "authorized") return new Response(null,{status:403,headers});
  return Response.json({ role:"platform_owner" },{headers});
}
