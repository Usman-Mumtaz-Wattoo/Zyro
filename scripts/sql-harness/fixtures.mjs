// Runs the rollback-only fixtures in supabase/tests against a disposable PGlite database.
import fs from "node:fs";
import path from "node:path";
import { fresh, root } from "./lib.mjs";
const dir = path.join(root, "supabase/tests");
let failed = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
  const db = await fresh();
  try { await db.exec(fs.readFileSync(path.join(dir, f), "utf8")); console.log("pass", f); }
  catch (e) { failed++; console.log("FAIL", f, "::", e.message.slice(0, 160)); }
  await db.close();
}
console.log(failed ? `${failed} fixture(s) failed` : "all fixtures passed");
