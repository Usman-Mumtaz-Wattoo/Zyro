export type AuditEvent = {
  id: number; created_at: string; action: string; entity_type: string | null; entity_ref: string | null;
  actor_email: string | null; actor_role: string | null; branch_name: string | null;
  previous_value: Record<string, unknown> | null; new_value: Record<string, unknown> | null;
};

/** "staff.role_changed" -> "Staff role changed". */
export function actionLabel(action: string): string {
  const text = action.replace(/[._]/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function show(value: unknown): string {
  if (value === null || value === undefined) return "none";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "none";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** One readable line describing what changed, or null when no before/after values were recorded. */
export function summarizeChange(event: Pick<AuditEvent, "previous_value" | "new_value">): string | null {
  const before = event.previous_value ?? {};
  const after = event.new_value ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  if (!keys.length) return null;
  return keys.map(key => {
    const previous = before[key], next = after[key];
    if (JSON.stringify(previous) === JSON.stringify(next)) return null;
    return event.previous_value ? `${key}: ${show(previous)} → ${show(next)}` : `${key}: ${show(next)}`;
  }).filter(Boolean).join("; ") || null;
}
