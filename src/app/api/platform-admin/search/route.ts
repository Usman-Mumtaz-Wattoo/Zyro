import { ownerSession } from "@/features/platform/access";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const session = await ownerSession();
  if (!session || session.state === "anonymous") return new Response(null, { status: 401, headers });
  if (session.state !== "authorized") return new Response(null, { status: 403, headers });
  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
  if (q.length < 2) return Response.json({ results: [] }, { headers });
  const { data, error } = await session.client.rpc("platform_search", { p_query: q });
  if (error) return Response.json({ error: "Search unavailable" }, { status: 503, headers });
  return Response.json({ results: Array.isArray(data) ? data : [] }, { headers });
}
