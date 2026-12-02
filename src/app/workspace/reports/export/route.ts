import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseSaleDateRange } from "@/features/sales/date-filters";
import { runReport } from "@/features/reports/fetch";
import { buildPdf, buildXlsx } from "@/features/reports/zip";
import { GROUPS, MONEY_KEYS, cell, columnsFor, csvCell, csvEscape, isGroup, type ReportRow } from "@/features/reports/model";

const HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const { client, organizationId } = await requireWorkspace("reports.read");
  const q = new URL(request.url).searchParams;
  const group = q.get("group");
  const { from, to, invalidDate, invalidOrder } = parseSaleDateRange(q.get("from") ?? undefined, q.get("to") ?? undefined);
  if (!isGroup(group) || !from || !to || invalidDate || invalidOrder) return new Response("Invalid report request", { status: 400, headers: HEADERS });
  const branch = q.get("branch");
  const { data, error } = await runReport(client, organizationId, group, branch || null, from, to);
  if (error) return new Response(error.code === "22023" ? error.message : "Report unavailable", { status: error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500, headers: HEADERS });
  const columns = columnsFor(group);
  const base = `sales-${GROUPS.find(([k]) => k === group)![0]}-${from}-to-${to}`;
  const format = q.get("format");
  if (format === "xlsx") {
    const rows = ((data ?? []) as ReportRow[]).map(row => columns.map(([k]) => (MONEY_KEYS.has(k) && row[k] !== null && row[k] !== undefined ? Number(row[k]) / 100 : csvCell(row, k) as string | number)));
    const bytes = buildXlsx(GROUPS.find(([k]) => k === group)![1], columns.map(([, h]) => h), rows);
    return new Response(new Blob([bytes as BlobPart]), { headers: { ...HEADERS, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${base}.xlsx"` } });
  }
  if (format === "pdf") {
    const bytes = buildPdf(`${GROUPS.find(([k]) => k === group)![1]} report`, `${from} to ${to} (Asia/Karachi). Amounts in PKR.`, columns.map(([, h]) => h), ((data ?? []) as ReportRow[]).map(row => columns.map(([k]) => cell(row, k))));
    return new Response(new Blob([bytes as BlobPart]), { headers: { ...HEADERS, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${base}.pdf"` } });
  }
  const lines = [columns.map(([, h]) => csvEscape(h)).join(",")];
  for (const row of (data ?? []) as ReportRow[]) lines.push(columns.map(([k]) => csvEscape(csvCell(row, k))).join(","));
  const name = `sales-${GROUPS.find(([k]) => k === group)![0]}-${from}-to-${to}.csv`;
  return new Response("﻿" + lines.join("\r\n") + "\r\n", { headers: { ...HEADERS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}
