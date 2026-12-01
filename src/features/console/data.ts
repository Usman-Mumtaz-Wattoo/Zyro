import "server-only";
import { requireOwner } from "@/features/platform/access";

export type Result<T> = { data: T | null; error: string | null };

const MISSING = ["PGRST202", "42883", "PGRST205", "42P01"];

function describe(code?: string) {
  if (code && MISSING.includes(code)) return "The Control Center database migrations have not been deployed to this project yet.";
  if (code === "42501") return "Your session is not authorized for this information.";
  return "This information could not be loaded. Please try again.";
}

/** Owner-authorized RPC read. Every call re-verifies the owner session server-side. */
export async function read<T>(fn: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
  const { client } = await requireOwner();
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    console.error(`console read failed: fn=${fn} code=${error.code ?? "unknown"}`);
    return { data: null, error: describe(error.code) };
  }
  return { data: data as T, error: null };
}

export type Paged<T> = { total: number; rows: T[] };

// ---- Search-param helpers -------------------------------------------------
export type Params = Record<string, string | string[] | undefined>;
export function param(sp: Params, key: string, allowed?: readonly string[]) {
  const raw = sp[key];
  const value = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  if (!value) return undefined;
  if (allowed && !allowed.includes(value)) return undefined;
  return value;
}
export function pageParam(sp: Params) {
  const raw = param(sp, "page");
  const n = raw && /^\d{1,4}$/.test(raw) ? Number(raw) : 1;
  return Math.min(Math.max(n, 1), 2000);
}
export function dateParam(sp: Params, key: string) {
  const raw = param(sp, key);
  return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : undefined;
}
export function uuidParam(sp: Params, key: string) {
  const raw = param(sp, key);
  return raw && isUuid(raw) ? raw : undefined;
}
export function isUuid(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
export function filters(entries: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(entries).filter(([, v]) => v !== undefined && v !== ""));
}
export const PAGE_SIZE = 25;

/** Request-time clock for server components (kept out of render bodies for lint purity). */
export function serverNow() { return Date.now(); }

export async function timedRead<T>(fn: string, args: Record<string, unknown> = {}) {
  const started = performance.now();
  const result = await read<T>(fn, args);
  return { result, ms: Math.round(performance.now() - started) };
}
