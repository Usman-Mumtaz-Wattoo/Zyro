import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseSaleDateRange } from "@/features/sales/date-filters";
import { GROUPS, columnsFor, csvCell, csvEscape, isGroup, type ReportRow } from "@/features/reports/model";

const HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const { client, organizationId } = await requireWorkspace("reports.read");
  const q = new URL(request.url).searchParams;
  const group = q.get("group");
  const { from, to, invalidDate, invalidOrder } = parseSaleDateRange(q.get("from") ?? undefined, q.get("to") ?? undefined);
  if (!isGroup(group) || !from || !to || invalidDate || invalidOrder) return new Response("Invalid report request", { status: 400, headers: HEADERS });
  const branch = q.get("branch");
  const { data, error } = await client.rpc("report_sales", { p_organization_id: organizationId, p_branch_id: branch || null, p_from: from, p_to: to, p_group: group });
  if (error) return new Response(error.code === "22023" ? error.message : "Report unavailable", { status: error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500, headers: HEADERS });
  const columns = columnsFor(group);
  const lines = [columns.map(([, h]) => csvEscape(h)).join(",")];
  for (const row of (data ?? []) as ReportRow[]) lines.push(columns.map(([k]) => csvEscape(csvCell(row, k))).join(","));
  const name = `sales-${GROUPS.find(([k]) => k === group)![0]}-${from}-to-${to}.csv`;
  return new Response("﻿" + lines.join("\r\n") + "\r\n", { headers: { ...HEADERS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}
