import { ownerSession } from "@/features/platform/access";
import { exportCsv } from "@/features/console/export";

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const session = await ownerSession();
  if (!session || session.state === "anonymous") return new Response(null, { status: 401, headers });
  if (session.state !== "authorized") return new Response(null, { status: 403, headers });
  const { kind } = await params;
  const result = await exportCsv(session.client, kind, new URL(request.url).searchParams);
  if (!result) return new Response("Unknown export", { status: 404, headers });
  if ("error" in result) return new Response(result.error, { status: 503, headers });
  return new Response(result.csv, { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="zyro-${kind}-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
