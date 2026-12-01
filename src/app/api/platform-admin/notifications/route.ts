import { z } from "zod";
import { ownerSession } from "@/features/platform/access";

const headers = { "Cache-Control": "private, no-store" };

async function authorized() {
  const session = await ownerSession();
  if (!session || session.state === "anonymous") return { response: new Response(null, { status: 401, headers }) };
  if (session.state !== "authorized") return { response: new Response(null, { status: 403, headers }) };
  return { client: session.client };
}

export async function GET() {
  const auth = await authorized(); if ("response" in auth) return auth.response;
  const { data, error } = await auth.client.rpc("platform_notifications");
  if (error) return Response.json({ error: "Notifications unavailable" }, { status: 503, headers });
  return Response.json(data ?? { items: [], unread: 0 }, { headers });
}

// Same-origin JSON only; the owner session cookie is SameSite=Lax and Content-Type forces a CORS preflight.
export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return new Response(null, { status: 415, headers });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403, headers });
  const auth = await authorized(); if ("response" in auth) return auth.response;
  const body = z.object({ keys: z.array(z.string().max(200)).max(50).optional(), all: z.boolean().optional() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400, headers });
  const { error } = await auth.client.rpc("platform_notifications_mark", { p_keys: body.data.keys ?? [], p_all: body.data.all ?? false });
  if (error) return new Response(null, { status: 503, headers });
  return Response.json({ ok: true }, { headers });
}
