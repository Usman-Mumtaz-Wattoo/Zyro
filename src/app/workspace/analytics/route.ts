import { requireWorkspace } from "@/lib/permissions/workspace";
import { isPeriod } from "@/features/dashboard/model";
import { readAnalytics } from "@/features/dashboard/read";

export async function GET(request: Request) {
  const period = new URL(request.url).searchParams.get("period");
  const headers = { "Cache-Control": "private, no-store" };
  if (!isPeriod(period)) return new Response(null, { status: 400, headers });
  const { client, organizationId, user, role } = await requireWorkspace();
  if (request.headers.get("X-Workspace-Scope") !== [organizationId,user.id,role].join("/")) {
    return new Response(null, {status: 403, headers});
  }
  try { return Response.json(await readAnalytics(client, organizationId, period), {headers}); }
  catch { return new Response(null,{status:503, headers}); }
}
