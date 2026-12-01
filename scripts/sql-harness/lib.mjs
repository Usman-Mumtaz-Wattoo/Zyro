// Disposable in-memory PostgreSQL (PGlite) with a minimal Supabase `auth` stub.
// Applies every repository migration in order. Never connects to a real project.
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, "../..");
export async function fresh({ before } = {}) {
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(here, "auth_stub.sql"), "utf8"));
  const dir = path.join(root, "supabase/migrations");
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".sql") && (!before || f < before)).sort()) {
    try { await db.exec(fs.readFileSync(path.join(dir, f), "utf8")); }
    catch (e) { throw new Error(`${f}: ${e.message}${e.where ? " @ " + e.where : ""}`); }
  }
  return db;
}
